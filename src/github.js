/**
 * Lightweight GitHub REST API client using Node 22 built-in fetch.
 */

const GITHUB_API = "https://api.github.com";

export class GitHubClient {
  constructor({ token, owner, repo, fetchImpl = fetch }) {
    this.token = token;
    this.owner = owner;
    this.repo = repo;
    this.fetch = fetchImpl;
  }

  async request(path, { method = "GET", body, accept = "application/vnd.github+json", rawText = false } = {}) {
    const res = await this.fetch(`${GITHUB_API}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${this.token}`,
        Accept: accept,
        "X-GitHub-Api-Version": "2022-11-28",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`GitHub API ${method} ${path} failed (${res.status}): ${text}`);
    }

    if (res.status === 204) return null;
    if (rawText || accept.includes("diff")) return res.text();
    return res.json();
  }

  getPullRequest(prNumber) {
    return this.request(`/repos/${this.owner}/${this.repo}/pulls/${prNumber}`);
  }

  getPullRequestDiff(prNumber) {
    return this.request(`/repos/${this.owner}/${this.repo}/pulls/${prNumber}`, {
      accept: "application/vnd.github.v3.diff",
    });
  }

  getPullRequestFiles(prNumber) {
    return this.request(`/repos/${this.owner}/${this.repo}/pulls/${prNumber}/files?per_page=100`);
  }

  getCheckRuns(ref) {
    return this.request(`/repos/${this.owner}/${this.repo}/commits/${ref}/check-runs`);
  }

  getJobLogs(jobId) {
    return this.request(`/repos/${this.owner}/${this.repo}/actions/jobs/${jobId}/logs`, {
      rawText: true,
    });
  }

  listIssueComments(prNumber) {
    return this.request(`/repos/${this.owner}/${this.repo}/issues/${prNumber}/comments?per_page=100`);
  }

  createIssueComment(prNumber, body) {
    return this.request(`/repos/${this.owner}/${this.repo}/issues/${prNumber}/comments`, {
      method: "POST",
      body: { body },
    });
  }

  updateIssueComment(commentId, body) {
    return this.request(`/repos/${this.owner}/${this.repo}/issues/comments/${commentId}`, {
      method: "PATCH",
      body: { body },
    });
  }

  createPullRequestReview(prNumber, { body, event = "COMMENT", comments = [] }) {
    return this.request(`/repos/${this.owner}/${this.repo}/pulls/${prNumber}/reviews`, {
      method: "POST",
      body: { body, event, comments },
    });
  }

  mergePullRequest(prNumber, { commitTitle, mergeMethod = "squash" } = {}) {
    return this.request(`/repos/${this.owner}/${this.repo}/pulls/${prNumber}/merge`, {
      method: "PUT",
      body: {
        merge_method: mergeMethod,
        ...(commitTitle ? { commit_title: commitTitle } : {}),
      },
    });
  }
}
