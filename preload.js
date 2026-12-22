const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("modManagerApi", {
  initApp: () => ipcRenderer.invoke("init-app"),
  changeGameLocation: () => ipcRenderer.invoke("change-game-location"),
  setModEnabled: (modId, enabled) => ipcRenderer.invoke("set-mod-enabled", modId, enabled),
  refreshMods: () => ipcRenderer.invoke("refresh-mods"),
  enableAllMods: () => ipcRenderer.invoke("enable-all-mods"),
  disableAllMods: () => ipcRenderer.invoke("disable-all-mods"),
  setModsFolderOverride: () => ipcRenderer.invoke("set-mods-folder-override"),
  clearModsFolderOverride: () => ipcRenderer.invoke("clear-mods-folder-override"),
  setUnpackedAssetsPath: () => ipcRenderer.invoke("set-unpacked-assets-path"),
  clearUnpackedAssetsPath: () => ipcRenderer.invoke("clear-unpacked-assets-path"),
  packageAllMods: (modsFolder) => ipcRenderer.invoke("package-all-mods", modsFolder),
  installModExtras: (modFolderPath) => ipcRenderer.invoke("install-mod-extras", modFolderPath),
  verifyModExtras: (modFolderPath) => ipcRenderer.invoke("verify-mod-extras", modFolderPath),
  installModFromZip: () => ipcRenderer.invoke("install-mod-from-zip"),
  installModFromFile: (filePath, options) => ipcRenderer.invoke("install-mod-from-file", filePath, options),
  previewModFile: (filePath) => ipcRenderer.invoke("preview-mod-file", filePath),
  notifyRendererReady: () => ipcRenderer.invoke("renderer-ready"),
  onOpenModFile: (callback) => {
    const handler = (_, files) => callback(files);
    ipcRenderer.on("open-mod-file", handler);
    return () => ipcRenderer.removeListener("open-mod-file", handler);
  },
  cancelImport: () => ipcRenderer.send('stop-import'),
  onImportProgress: (callback) => {
    const handler=(_,payload)=>callback(payload);
    ipcRenderer.on('import-progress',handler);
    return ()=>ipcRenderer.removeListener('import-progress',handler);
  },
  onPackageProgress: (callback) => {
    const handler = (_, payload) => callback(payload);
    ipcRenderer.on("package-progress", handler);
    return () => ipcRenderer.removeListener("package-progress", handler);
  },
  openModsFolder: (modsFolder) => ipcRenderer.invoke("open-mods-folder", modsFolder),
  openExternalUrl: (url) => ipcRenderer.invoke("open-external-url", url),
  openModFolder: (modFolderPath) => ipcRenderer.invoke("open-mod-folder", modFolderPath),
  pickSaveJjkmodPath: (modFolderPath) => ipcRenderer.invoke("pick-save-jjkmod-path", modFolderPath),
  packageSingleMod: (modFolderPath, outPath) => ipcRenderer.invoke("package-single-mod", modFolderPath, outPath),
  createModManifest: (modFolderPath) => ipcRenderer.invoke("create-mod-manifest", modFolderPath),
  validateModJson: (modFolderPath) => ipcRenderer.invoke("validate-mod-json", modFolderPath),
  setModPriority: (modFolderPath, priority) => ipcRenderer.invoke("set-mod-priority", modFolderPath, priority),
  getInstallStatus: () => ipcRenderer.invoke("get-install-status"),
  setVerboseOutput: (verbose) => ipcRenderer.invoke("set-verbose-output", verbose),
  launchGame: () => ipcRenderer.invoke("launch-game"),
  checkRequirements: () => ipcRenderer.invoke("check-requirements"),
  installRequirement: (reqId) => ipcRenderer.invoke("install-requirement", reqId),
  getSetupStatus: () => ipcRenderer.invoke("get-setup-status"),
  deleteLegacySetup: (targetIds) => ipcRenderer.invoke("delete-legacy-setup", targetIds),
  completeSetupWizard: () => ipcRenderer.invoke("complete-setup-wizard"),
  checkAppUpdate: () => ipcRenderer.invoke("check-app-update"),
});
