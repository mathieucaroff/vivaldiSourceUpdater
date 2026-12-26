import {
  awaitInstanceDeletion,
  awaitInstanceReady,
  createInstance,
  deleteInstance,
  getInstanceIp,
  listInstances,
} from "./utils/digitalOcean"
import { parseRelayedMail, sendMail } from "./utils/email"
import { getNewSourceArchives } from "./utils/sourceParser"
import { getLastRepositoryVersion } from "./utils/github"
import { config, dropletEnvFile } from "./config"
import { retryAsync } from "./utils/retry"
import { runSSH } from "./utils/ssh"

/**
 * Check for new Vivaldi source code archives on the GitHub repository,
 * compared to the last version of the Vivaldi-browser repository. If new
 * archives are found, create a Digital Ocean instance to process them.
 */
async function sourcePublicationCheck() {
  let dropletId = 0

  try {
    await sendMail(
      "Vivaldi Source Publication Check Started",
      "Starting daily check for new Vivaldi source code"
    )
    // Get the last version from the last repository commit via the GitHub GraphQL API
    const lastRepositoryVersion = await getLastRepositoryVersion()

    const newArchives = await getNewSourceArchives(lastRepositoryVersion)
    console.log(
      `Last repository version: ${lastRepositoryVersion}. New versions: ${
        newArchives.map((archive) => archive.version).join(", ") || "none"
      }`
    )

    if (newArchives.length > 0) {
      // Create high-performance instance
      dropletId = await createInstance()
      await sendMail(
        "New Vivaldi Source found, instance created",
        `Found ${newArchives.length} new source archive(s). Created instance ${dropletId} to process them.`
      )

      // Wait for instance to be ready
      try {
        await awaitInstanceReady(dropletId, 2_000, 300) // check every 2 seconds, for 10 minutes
      } catch (e) {
        await sendMail(
          "FAILED Instance Creation",
          `Instance ${dropletId} did not become ready: ${e}`
        )
        throw e
      }

      try {
        await setupAndStartInstance(dropletId)
      } catch (e) {
        await sendMail(
          "FAILED Instance Setup",
          `Instance ${dropletId} set up and start failed with message: ${(e as any).message}`
        )
        throw e
      }

      try {
        await awaitInstanceDeletion(dropletId, 10_000, 900) // check every 10 seconds for 2h30
      } catch (e) {
        await sendMail(
          "FAILED Instance Processing",
          `Instance ${dropletId} reached timeout before it finished processing the data (its deletion was not detected).`
        )
        throw e
      }

      await sendMail(
        "Instance Deleted",
        `Instance ${dropletId} was correctly deleted after processing`
      )
    }
  } catch (error) {
    process.exitCode = 1
    await sendMail("Vivaldi Source Check Error", `Error during source check: ${error}`)
    if (dropletId) {
      try {
        await deleteInstance(dropletId)
        await sendMail(
          "Instance Deletion",
          `Instance ${dropletId} was correctly deleted after an error occurred.`
        )
      } catch (secondError) {
        await sendMail(
          "Vivaldi Source Updater WARNING",
          `Error-handling deletion of instance ${dropletId} produced an error: ${secondError}. You should check whether the instances has been deleted in the Digital Ocean webapp.`
        )
      }
    }
  }
}

/**
 * Given an instance ID, get its IP, connect to it via SSH and install the
 * dependencies needed to run the updater scripts:
 * - NodeJS, with yarn berry
 * - Git
 * Then clone the updater repository, install its dependencies using yarn
 * build the code with TypeScript and run it.
 */
async function setupAndStartInstance(dropletId: number) {
  // Get the IP address of the instance
  const instanceIp = await getInstanceIp(dropletId)

  // Wait for the first boot setup to finish, as it holds the apt lock. Its exit
  // code is ignored because it is non-zero for mere warnings.
  await runSSH(instanceIp, "cloud-init status --wait || true")

  // Install dependencies on the instance
  await retryAsync(
    () =>
      runSSH(
        instanceIp,
        "export DEBIAN_FRONTEND=noninteractive; apt-get update && apt-get install -y nodejs npm git curl xz-utils"
      ),
    5_000,
    10
  )

  // Install Yarn (Berry version). Corepack 0.33 is the last one to support the
  // NodeJS 18 of Ubuntu 24.04. The version of yarn comes from package.json.
  await runSSH(instanceIp, "npm install -g corepack@0.33.0 && corepack enable")

  // Clone the updater repository
  await runSSH(
    instanceIp,
    `git clone https://github.com/${config.github.updaterRepository}.git updater`
  )

  // Install dependencies and build
  await runSSH(
    instanceIp,
    "cd updater && export COREPACK_ENABLE_DOWNLOAD_PROMPT=0 && yarn install --immutable && yarn build"
  )

  // Pass the secrets through stdin so that they never appear in a command line
  await runSSH(instanceIp, "umask 077 && cat > updater/.env", { stdin: dropletEnvFile })

  // Run the updater, sending the emails that the droplet cannot send itself
  const pendingMails: Promise<void>[] = []
  try {
    await runSSH(instanceIp, `cd updater && node dist/sourceUpdate.js ${dropletId}`, {
      onLine: (line) => {
        const mail = parseRelayedMail(line)
        if (mail) {
          pendingMails.push(sendMail(mail.subject, mail.body))
        }
      },
    })
  } catch (error) {
    // The instance deletes itself at the end, which may cut the connection
    // before the exit code is received. This is a success if it is gone.
    await new Promise((resolve) => setTimeout(resolve, 15_000))
    const instances = await listInstances()
    if (instances.some((instance: any) => instance.id === dropletId)) {
      throw error
    }
  } finally {
    await Promise.all(pendingMails)
  }
}

sourcePublicationCheck()
