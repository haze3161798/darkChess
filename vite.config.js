// Vite 設定檔
import { defineConfig } from 'vite';

export default defineConfig({
  // 用相對路徑載入檔案，這樣放在 GitHub Pages 的子路徑（/darkChess/）底下也能正常運作
  base: './',
});
