// Run the downloaded Windows binary in an isolated Actions job with WebView2's test interface.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { dirname } from "node:path";

const port = 9223;
const binary = process.env.INSTALLED_DESKTOP;
const app = spawn(binary, [], {
  cwd: dirname(binary),
  stdio: "ignore",
  env: {
    ...process.env,
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--disable-gpu --remote-debugging-port=" + port,
  },
});

async function waitFor(check, message) {
  for (let attempt = 0; attempt < 150; attempt++) {
    if (app.exitCode !== null) throw new Error("Desktop exited early: " + app.exitCode);
    const result = await check();
    if (result) return result;
    await delay(200);
  }
  throw new Error(message);
}

let socket;
let sequence = 0;
async function command(method, params) {
  const id = ++sequence;
  const response = new Promise((resolve, reject) => {
    function receive(event) {
      const data = JSON.parse(event.data);
      if (data.id !== id) return;
      socket.removeEventListener("message", receive);
      if (data.error) reject(new Error("WebView2 command failed: " + method));
      else resolve(data.result);
    }
    socket.addEventListener("message", receive);
  });
  socket.send(JSON.stringify({ method, params, id }));
  return response;
}

async function evaluate(expression) {
  const { result, exceptionDetails } = await command("Runtime.evaluate", { expression, returnByValue: true });
  if (exceptionDetails) throw new Error("WebView2 evaluation failed");
  return result.value;
}

try {
  let connected = false;
  const page = await waitFor(async () => {
    const response = await fetch("http://127.0.0.1:" + port + "/json/list").catch(() => null);
    if (!response?.ok) return;
    const pages = await response.json();
    if (!connected) console.log("Connected to WebView2 on loopback");
    connected = true;
    return pages.find((item) => item.type === "page" && item.url && item.url !== "about:blank");
  }, "WebView2 did not expose the application page");
  socket = new WebSocket(page.webSocketDebuggerUrl);
  await once(socket, "open");
  await waitFor(() => evaluate('document.querySelector(".quote-source")?.textContent === "普通文档 · 第 1 行"'), "Missing first document");
  await command("Input.dispatchKeyEvent", { type: "keyDown", key: "ArrowDown", code: "ArrowDown", windowsVirtualKeyCode: 40 });
  await command("Input.dispatchKeyEvent", { type: "keyUp", key: "ArrowDown", code: "ArrowDown", windowsVirtualKeyCode: 40 });
  await waitFor(() => evaluate('document.querySelector(".quote-source")?.textContent === "特别录音 · 第 1 行"'), "Keyboard selection failed");
  await evaluate('document.querySelector(".primary-button").click()');
  await waitFor(() => evaluate('document.querySelector(".job-status").textContent.includes("mock-special-demo")'), "Mock command failed");
  console.log("Downloaded Windows application passed startup, document selection and mock IPC checks.");
} finally {
  socket?.close();
  app.kill();
}
