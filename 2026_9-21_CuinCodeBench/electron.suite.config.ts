import { defineConfig } from 'electron-vite'
import { resolve } from 'node:path'
import standalone from './electron.vite.config'

// 保留原独立应用配置与 out/；统一工作台使用独立产物目录。
export default defineConfig({
  ...standalone,
  main: {
    ...standalone.main,
    build: {
      ...standalone.main?.build,
      outDir: 'out-suite/main',
      rollupOptions: {
        input: {
          'study-backend': resolve(__dirname, 'src/main/study-suite.ts'),
          'backup-worker': resolve(__dirname, 'src/main/backup/backup-worker.ts')
        }
      }
    }
  },
  preload: {
    ...standalone.preload,
    build: { ...standalone.preload?.build, outDir: 'out-suite/preload' }
  },
  renderer: {
    ...standalone.renderer,
    build: { ...standalone.renderer?.build, outDir: resolve(__dirname, 'out-suite/renderer') }
  }
})
