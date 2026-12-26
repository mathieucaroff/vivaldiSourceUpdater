import { spawn } from "child_process"
import fs from "fs"
import os from "os"
import path from "path"
import { createInterface } from "readline"
import { config } from "../config"

let keyPath = ""

/** Write the private key to a temporary file, leaving the keys of ~/.ssh untouched */
function getKeyPath(): string {
  if (!keyPath) {
    const { sshPrivateKey } = config.digitalOcean
    if (!sshPrivateKey) {
      throw new Error("SSH_PRIVATE_KEY is not set")
    }
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vivaldi-updater-"))
    process.on("exit", () => fs.rmSync(directory, { recursive: true, force: true }))
    keyPath = path.join(directory, "key")
    // OpenSSH rejects keys which do not end with a newline
    fs.writeFileSync(keyPath, sshPrivateKey.trim() + "\n", { mode: 0o600 })
  }
  return keyPath
}

/**
 * Run a command on the instance, as root, streaming its output to the console.
 * @param stdin text to feed to the command; use it to pass secrets, since the
 * command itself is logged and is part of the error messages
 */
export async function runSSH(
  ip: string,
  command: string,
  { stdin = "", onLine }: { stdin?: string; onLine?: (line: string) => void } = {}
): Promise<void> {
  console.log(`[SSH]: ${command}`)
  const start = Date.now()

  const child = spawn("ssh", [
    ...["-i", getKeyPath()],
    ...["-o", "IdentitiesOnly=yes"],
    ...["-o", "BatchMode=yes"],
    ...["-o", "StrictHostKeyChecking=no"],
    ...["-o", "ConnectTimeout=5"],
    // Keep the connection alive during long silent operations
    ...["-o", "ServerAliveInterval=30"],
    ...["-o", "ServerAliveCountMax=10"],
    `root@${ip}`,
    command,
  ])

  let lastErrorLines: string[] = []
  createInterface({ input: child.stdout }).on("line", (line) => {
    console.log(line)
    onLine?.(line)
  })
  createInterface({ input: child.stderr }).on("line", (line) => {
    console.error(line)
    lastErrorLines = [...lastErrorLines, line].slice(-10)
  })
  // Ignore EPIPE: if ssh dies early, its exit code is reported below
  child.stdin.on("error", () => {})
  child.stdin.end(stdin)

  const code = await new Promise<number | null>((resolve, reject) => {
    child.on("error", reject)
    child.on("close", resolve)
  })
  console.log(`Command took ${Date.now() - start}ms`)
  if (code !== 0) {
    throw new Error(`SSH command "${command}" exited with ${code}: ${lastErrorLines.join("\n")}`)
  }
}
