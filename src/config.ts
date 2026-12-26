import dotenv from "dotenv"
dotenv.config()

export const config = {
  digitalOcean: {
    apiToken: process.env.DO_API_TOKEN ?? "",
    // ID or fingerprint
    sshKeyId: process.env.DO_SSH_KEY_ID ?? "",
    sshPrivateKey: (process.env.SSH_PRIVATE_KEY ?? "").replace(/;/g, "\n"),
  },
  smtp: {
    server: process.env.SMTP_SERVER ?? "",
    port: Number(process.env.SMTP_PORT),
    username: process.env.SMTP_USERNAME ?? "",
    password: process.env.SMTP_PASSWORD ?? "",
  },
  github: {
    vivaldiRepository: "ric2b/Vivaldi-browser",
    updaterRepository: "mathieucaroff/vivaldiSourceUpdater",
    token: process.env.GH_TOKEN ?? "",
  },
  git: {
    user: {
      name: "Mathieu CAROFF",
      email: process.env.GIT_USER_EMAIL ?? "",
    },
  },
}

/** Content of the .env file of the droplet: only what sourceUpdate needs */
export const dropletEnvFile = ["DO_API_TOKEN", "GH_TOKEN", "GIT_USER_EMAIL"]
  .map((name) => `${name}='${process.env[name] ?? ""}'\n`)
  .join("")

/** Remove the secrets from a text which is about to be logged or emailed */
export function redactSecrets(text: string): string {
  const secretList = [
    config.digitalOcean.apiToken,
    config.digitalOcean.sshPrivateKey,
    config.smtp.password,
    config.github.token,
  ]
  return secretList.filter(Boolean).reduce((t, secret) => t.split(secret).join("***"), text)
}
