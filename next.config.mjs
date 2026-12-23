import { execFileSync } from "node:child_process";

// Build identity is fixed to the checked-out source, not the latest branch head.
let commit = process.env.VERCEL_GIT_COMMIT_SHA || "";
if (!/^[a-f0-9]{40}$/i.test(commit)) {
  try {
    commit = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch { commit = ""; }
}
/** @type {import('next').NextConfig} */
const nextConfig = {
  env: { NEXT_PUBLIC_BUILD_COMMIT: /^[a-f0-9]{40}$/i.test(commit) ? commit : "local" }
};
export default nextConfig;
