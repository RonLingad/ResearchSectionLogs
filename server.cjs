
const { spawn } = require("child_process");

const server = spawn(
  process.execPath,
  [
    "node_modules/vite/bin/vite.js",
    "--host",
    "0.0.0.0"
  ],
  {
    cwd: __dirname,
    stdio: "inherit",
    windowsHide: true
  }
);

server.on("error", (error) => {
  console.error("Vite failed to start:", error);
  process.exit(1);
});

server.on("exit", (code) => {
  process.exit(code ?? 0);
});
