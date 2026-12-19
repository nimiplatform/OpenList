import './overlay/styles.css';
import { initNimiShellForNativeRenderer } from './nimi/shell-bootstrap.js';
import { attachOpenListStorageProvider } from './nimi/storage-provider.js';
import { mountOpenListOverlayApp } from './overlay/app.js';

initNimiShellForNativeRenderer();
attachOpenListStorageProvider();

const mountPoint = document.getElementById('app');
if (mountPoint) {
  mountOpenListOverlayApp(mountPoint);
}
