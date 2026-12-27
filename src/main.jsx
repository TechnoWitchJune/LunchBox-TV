import React from "react";
import ReactDOM from "react-dom/client";
import "./i18n";
import Root from "./Root";
import "./styles/global.css";

// The router is created per profile (store/session.js → resetRouter), since
// the start page is a profile setting.

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>,
);
