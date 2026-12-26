import { deleteInstance, listInstances } from "./utils/digitalOcean"
import { sendMail } from "./utils/email"

async function reportError(message: string) {
  process.exitCode = 1
  await sendMail("Vivaldi Source Updater - Security Check Error", message)
}

async function resourceDeletionCheck() {
  try {
    const instances = await listInstances()
    console.log(`Found ${instances.length} instance(s) to delete`)

    for (const instance of instances) {
      // A failure must not prevent the deletion of the other instances
      try {
        await deleteInstance(instance.id)
        await sendMail(
          "Vivaldi Source Updater - Security Check - Instance Deleted",
          `Deleted instance ${instance.id} during security check`
        )
      } catch (error) {
        await reportError(`Failed to delete instance ${instance.id}: ${error}`)
      }
    }
  } catch (error) {
    await reportError(`Error during security check: ${error}`)
  }
}

resourceDeletionCheck()
