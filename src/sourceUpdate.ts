import { execFile } from "child_process"
import fs from "fs"
import { promisify } from "util"
import { config } from "./config"
import { deleteInstance } from "./utils/digitalOcean"
import { relayMail } from "./utils/email"
import { GitManager } from "./utils/git"
import { getNewSourceArchives } from "./utils/sourceParser"
import { getLastRepositoryVersion } from "./utils/github"

const execFileAsync = promisify(execFile)

/** This script runs on the droplet */
async function sourceUpdate() {
  try {
    const thisInstanceId = Number(process.argv[2])
    if (!thisInstanceId) {
      throw new Error("The instance ID argument is missing or is not a number")
    }

    relayMail(
      "Vivaldi Source Update Started",
      "Starting update of the repository using the website source code"
    )
    const lastRepositoryVersion = await getLastRepositoryVersion()

    const newArchives = await getNewSourceArchives(lastRepositoryVersion)

    // Define the work directory for the repository
    let workDir = `/tmp/vivaldi-${lastRepositoryVersion}`

    // Setup git manager
    const git = new GitManager(workDir)
    await git.setUser(config.git.user.name, config.git.user.email)

    // Clone repository into the work directory. The token is needed to push.
    await git.clone(
      `https://x-access-token:${config.github.token}@github.com/${config.github.vivaldiRepository}.git`
    )

    // Process each archive, from the oldest to the newest
    for (const archive of newArchives) {
      const newWorkDir = `/tmp/vivaldi-${archive.version}`
      const archiveFileName = `${newWorkDir}.tar.xz`

      console.log(`Downloading ${archive.url}`)
      await execFileAsync("curl", ["-fsSL", "--retry", "5", "-o", archiveFileName, archive.url])

      console.log(`Extracting ${archiveFileName}`)
      await execFileAsync("tar", ["-xf", archiveFileName, "-C", "/tmp"])
      fs.rmSync(archiveFileName)

      // Rename the extracted folder to the work directory
      fs.renameSync("/tmp/vivaldi-source", newWorkDir)

      await git.moveGitAndReadmeMd(newWorkDir)
      fs.rmSync(workDir, { recursive: true, force: true })
      workDir = newWorkDir

      console.log(`Committing and pushing ${archive.version}`)
      await git.createVersionCommitAndTag(archive.version)
      await git.push(archive.version)

      relayMail(
        "Vivaldi Source Update Progress",
        `Vivaldi archive ${archive.version} has been added and pushed`
      )
    }

    // Delete this instance
    await deleteInstance(thisInstanceId)
  } catch (error) {
    // The runner deletes the instance when this script fails
    process.exitCode = 1
    relayMail("Vivaldi Source Update Error", `Error during source update: ${error}`)
  }
}

sourceUpdate()
