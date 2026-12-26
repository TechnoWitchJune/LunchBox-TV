import React from "react";
import ReactDOM from "react-dom/client";
import "./i18n";
import App from "./App";
import { initRouter } from "./router";
import { storage, STORAGE_KEYS } from "./utils/storage";
import "./styles/global.css";

initRouter(storage.get(STORAGE_KEYS.START_PAGE) || "home");

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
