// Тесты гоняются без плагинов сборки: проверяется только логика (src/lib, src/game).
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    setupFiles: ['tests/setup.ts'],
    environment: 'node',
    // дни считаются по местному времени: фиксируем пояс Алматы, чтобы на сервере было так же
    env: { TZ: 'Asia/Almaty' },
  },
})
