import { config } from "../config"

/** @returns the version of the last "Added version x.y.z" commit of the Vivaldi repository */
export async function getLastRepositoryVersion(): Promise<string> {
  const query = `query ($repositoryOwner: String!, $repositoryName: String!) {
    repository(owner: $repositoryOwner, name: $repositoryName) {
      defaultBranchRef {
        target {
          ... on Commit {
            history(first: 50) {
              nodes {
                messageHeadline
              }
            }
          }
        }
      }
    }
  }`

  const [repositoryOwner, repositoryName] = config.github.vivaldiRepository.split('/')

  const response = await fetch("https://api.github.com/graphql", {
    method: 'POST',
    headers: {
        "Authorization": `Bearer ${config.github.token}`,
        "Content-Type": "application/json"
    },
    body: JSON.stringify({
      query,
      variables: {
        repositoryOwner,
        repositoryName,
      },
    })
  })
  const text = await response.text()
  if (!response.ok) {
    throw new Error(`GitHub API answered ${response.status} (check GH_TOKEN): ${text}`)
  }
  const content = JSON.parse(text)
  if (content.errors) {
    throw new Error(`GitHub API error: ${JSON.stringify(content.errors)}`)
  }

  // The last commit may be unrelated to a version (e.g. a README.md change)
  for (const { messageHeadline } of content.data.repository.defaultBranchRef.target.history.nodes) {
    const version = messageHeadline.match(/^Added version (\d+(?:\.\d+)+)/)?.[1]
    if (version) {
      return version as string
    }
  }
  throw new Error("No 'Added version x.y.z' commit found in the last 50 commits")
}