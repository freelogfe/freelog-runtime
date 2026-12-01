import { useEffect, useState } from "react";
import { createLoginWindow, type LoginStatus } from "freelog-runtime-core";

export default function useLoginWindow(onRegisterBlocked: () => void) {
  const [status, setStatus] = useState<LoginStatus | null>(null);
  const [loginWindow] = useState(() => createLoginWindow({
    onStatus(status, entry) {
      if (status === "blocked" && entry === "register") {
        setStatus(null);
        onRegisterBlocked();
        return;
      }
      setStatus(status);
    },
    features: "popup,width=1000,height=700",
  }));

  useEffect(() => () => loginWindow.dispose(), [loginWindow]);

  return { status, ...loginWindow };
}
