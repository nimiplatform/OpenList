import { contextBridge, ipcRenderer } from 'electron';
import { installNimiElectronRuntimeBridge } from '@nimiplatform/kit/shell/electron/preload-cjs';

installNimiElectronRuntimeBridge({ contextBridge, ipcRenderer });

contextBridge.exposeInMainWorld('openlistHost', {
  getServerInfo: () => ipcRenderer.invoke('openlist:get-server-info'),
  getStorageSnapshot: (activePath?: string) =>
    ipcRenderer.invoke('openlist:get-storage-snapshot', { activePath }),
  listFiles: (virtualPath: string) =>
    ipcRenderer.invoke('openlist:list-files', { path: virtualPath }),
  openDataDir: () => ipcRenderer.invoke('openlist:open-data-dir'),
  openDefaultFilesDir: () => ipcRenderer.invoke('openlist:open-default-files-dir'),
  invokeStorageOperation: (operation: string, inputJson: string) =>
    ipcRenderer.invoke('openlist:storage-op', { operation, inputJson }),
});
