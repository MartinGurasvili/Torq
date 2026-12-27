import { createRoot } from "react-dom/client";
import "../../src/app/globals.css";
import { GameHost } from "@/game/host/GameHost";

createRoot(document.getElementById("drive")).render(<GameHost />);
