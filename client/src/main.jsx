// // import { StrictMode } from 'react'
// // import { createRoot } from 'react-dom/client'
// // import { BrowserRouter } from 'react-router-dom'
// // import './index.css'
// // import App from './App.jsx'
// // import './mobile.css'

// // createRoot(document.getElementById('root')).render(
// //   <StrictMode>
// //     <BrowserRouter>
// //       <App />
// //     </BrowserRouter>
// //   </StrictMode>,
// // )

// import { StrictMode } from "react";
// import { createRoot } from "react-dom/client";
// import { BrowserRouter } from "react-router-dom";
// import * as maplibregl from "maplibre-gl";
// import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
// import "./index.css";
// import App from "./App.jsx";
// import "./mobile.css";

// maplibregl.setWorkerUrl(workerUrl);

// createRoot(document.getElementById("root")).render(
//   <StrictMode>
//     <BrowserRouter>
//       <App />
//     </BrowserRouter>
//   </StrictMode>,
// );






import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import * as maplibregl from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import "./index.css";
import App from "./App.jsx";
import ErrorBoundary from "./components/ErrorBoundary.jsx";
import "./mobile.css";

maplibregl.setWorkerUrl(workerUrl);

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <ErrorBoundary>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </ErrorBoundary>
  </StrictMode>,
);
