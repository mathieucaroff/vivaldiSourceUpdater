import nodemailer from "nodemailer"
import { config, redactSecrets } from "../config"

/** Marks the output lines which the GitHub runner must send as emails on behalf of the droplet */
const NOTIFICATION_PREFIX = "[notification]"

/**
 * Send a notification email. This never throws: a broken email configuration
 * must not prevent the actual work, nor the deletion of the instances. Instead,
 * the error is logged and the process exit code is set, so that the GitHub
 * workflow run is marked as failed.
 */
export async function sendMail(subject: string, body: string) {
  const text = redactSecrets(body)
  console.log(`[email] ${subject}: ${text}`)

  const { server, port, username, password } = config.smtp
  try {
    if (!server || !port || !username || !password) {
      throw new Error("SMTP_SERVER, SMTP_PORT, SMTP_USERNAME and SMTP_PASSWORD must all be set")
    }
    const transporter = nodemailer.createTransport({
      host: server,
      port,
      secure: port === 465,
      auth: { user: username, pass: password },
      connectionTimeout: 20_000,
      greetingTimeout: 20_000,
      socketTimeout: 30_000,
    })
    const info = await transporter.sendMail({ from: username, to: username, subject, text })
    console.log(`[email] accepted by ${server}: ${info.response}`)
  } catch (error) {
    console.error(`[email] FAILED to send "${subject}": ${redactSecrets(String(error))}`)
    process.exitCode = 1
  }
}

/**
 * To be used on the droplet, instead of sendMail: Digital Ocean blocks the SMTP
 * ports of droplets, so print the notification for the GitHub runner to send it.
 */
export function relayMail(subject: string, body: string) {
  console.log(NOTIFICATION_PREFIX + JSON.stringify({ subject, body: redactSecrets(body) }))
}

/** @returns the notification printed by relayMail, or undefined for any other output line */
export function parseRelayedMail(line: string): { subject: string; body: string } | undefined {
  if (!line.startsWith(NOTIFICATION_PREFIX)) {
    return undefined
  }
  try {
    return JSON.parse(line.slice(NOTIFICATION_PREFIX.length))
  } catch {
    return undefined
  }
}
