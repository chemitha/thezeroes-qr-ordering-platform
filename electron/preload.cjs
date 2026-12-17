const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('thezeroesDesktop', {
  isDesktop: true,
  platform: process.platform,
});
