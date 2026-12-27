const productName = "OpenTen8";
// "owner/name", set by GitHub Actions. A fork's builds update from the fork's releases.
const [owner, repo] = (process.env.GITHUB_REPOSITORY ?? "").split("/");

/** @type {import("electron-builder").Configuration} */
module.exports = {
  appId: "openten8.desktop",
  productName,
  copyright: "Copyright © OpenTen8",
  artifactName: "${productName}-${version}-${os}-${arch}.${ext}",

  directories: {
    output: "release",
    buildResources: "build"
  },

  files: ["out/**", "package.json"],
  extraResources: [{ from: "resources", to: "resources" }],

  protocols: [
    {
      name: `${productName} protocol`,
      schemes: ["openten8"]
    }
  ],

  win: {
    target: ["nsis"],
    icon: "build/icon.ico",
    executableName: productName
  },

  nsis: {
    oneClick: false,
    perMachine: false,
    allowToChangeInstallationDirectory: true,
    shortcutName: productName,
    uninstallDisplayName: productName,
    createDesktopShortcut: "always",
    createStartMenuShortcut: true
  },

  // macOS packaging remains defined so the same workflow can gain a macOS job
  // later without another identity/configuration redesign.
  mac: {
    target: ["dir", "dmg"],
    icon: "build/icon.png",
    category: "public.app-category.social-networking",
    extendInfo: {
      CFBundleDisplayName: productName,
      CFBundleName: productName,
      NSHumanReadableCopyright: "Copyright © OpenTen8",
      // Required: macOS terminates an app that calls `askForMediaAccess("microphone")`
      // without a usage string, so a packaged build would die the first time Radio
      // asked for the mic.
      NSMicrophoneUsageDescription:
        "OpenTen8 uses your microphone to transmit on your community's radio channels."
    }
  },

  publish: repo ? { provider: "github", owner, repo } : null
};
