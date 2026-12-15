import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // GitHub Pages のプロジェクトページ（https://<user>.github.io/<repo>/）でも
  // ローカルでもそのまま動くよう、アセット参照は相対パスにする。
  // 独自ドメインやユーザーページ（<user>.github.io リポジトリ）で公開する場合は
  // ここを '/' に変えること。
  base: './',
})
