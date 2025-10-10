#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const server = new McpServer({
	name: "gh-versions-mcp",
	version: "0.1.0",
});

const listReleasesInputShape = {
	owner: z
		.string()
		.min(1, "owner is required")
		.describe("GitHub organization or user that owns the repository"),
	repository: z
		.string()
		.min(1, "repository is required")
		.describe("Repository name to inspect for published releases"),
};

const listReleasesOutputShape = {
	repository: z.string(),
	releases: z.array(z.string()),
	source: z.string(),
	retrievedAt: z.string(),
};

const listReleasesOutputSchema = z.object(listReleasesOutputShape);

server.registerTool(
	"list-github-releases",
	{
		title: "List GitHub Releases",
		description: [
			"Fetch up to 20 recent GitHub release tags for the requested <owner>/<repository>.",
			"After receiving the list, analyze whether the newest major version has accumulated enough patches to be considered stable.",
			"If the newest major looks immature (few patches or very recent), present both options—using the latest release versus sticking with the latest patch from the previous major—along with reasons to choose each path.",
			"When both options remain viable, clearly ask the user which path they prefer unless they have opted out of further interaction; otherwise, choose based on stability and explain your reasoning.",
			"Always mention if the repository has no releases, if pre-releases dominate, or if GitHub returned fewer than 20 entries.",
			"Cross-check the output before suggesting installation steps or upgrades.",
		].join(" "),
		inputSchema: listReleasesInputShape,
		outputSchema: listReleasesOutputShape,
	},
	async ({ owner, repository }) => {
		const apiUrl = new URL(
			`https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
				repository,
			)}/releases`,
		);
		apiUrl.searchParams.set("per_page", "20");

		const response = await fetch(apiUrl, {
			headers: {
				Accept: "application/vnd.github+json",
				"User-Agent":
					"gh-versions-mcp/1.0.0 (https://github.com/tenkoh/gh-versions-mcp)",
			},
		});

		if (response.status === 404) {
			throw new Error(`Repository not found: ${owner}/${repository}`);
		}

		if (!response.ok) {
			const body = await response.text();
			throw new Error(
				`Failed to fetch releases for ${owner}/${repository}: ${response.status} ${response.statusText} - ${body}`,
			);
		}

		const payload = await response.json();
		if (!Array.isArray(payload)) {
			throw new Error(
				`Unexpected response format when fetching releases for ${owner}/${repository}`,
			);
		}

		const releases = payload
			.map((release) => {
				if (release && typeof release === "object") {
					if (
						typeof release.tag_name === "string" &&
						release.tag_name.trim().length > 0
					) {
						return release.tag_name.trim();
					}
					if (
						typeof release.name === "string" &&
						release.name.trim().length > 0
					) {
						return release.name.trim();
					}
				}
				return null;
			})
			.filter((tag) => typeof tag === "string");

		const result = {
			repository: `${owner}/${repository}`,
			releases,
			source: apiUrl.toString(),
			retrievedAt: new Date().toISOString(),
		};

		listReleasesOutputSchema.parse(result);

		return {
			content: [
				{
					type: "text",
					text: JSON.stringify(result, null, 2),
				},
			],
			structuredContent: result,
		};
	},
);

async function main() {
	const transport = new StdioServerTransport();
	await server.connect(transport);
}

main().catch((error) => {
	console.error("Fatal server error:", error);
	process.exit(1);
});
