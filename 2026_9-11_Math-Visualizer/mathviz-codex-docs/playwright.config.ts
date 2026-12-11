import { defineConfig, devices } from "@playwright/test";
export default defineConfig({
 testDir:"./tests/e2e", fullyParallel:true, forbidOnly:!!process.env.CI, retries:process.env.CI ? 2 : 0, reporter:"list",
 use:{baseURL:"http://127.0.0.1:3100",trace:"retain-on-failure", channel:process.env.PLAYWRIGHT_CHANNEL || undefined},
 projects:[{name:"desktop",use:{...devices["Desktop Chrome"]}},{name:"mobile",use:{...devices["iPhone 13"],defaultBrowserType:"chromium"}}],
 webServer:{command:"pnpm exec next start --hostname 127.0.0.1 --port 3100",url:"http://127.0.0.1:3100/lab",reuseExistingServer:false,env:{NEXT_TELEMETRY_DISABLED:"1"}}
});

