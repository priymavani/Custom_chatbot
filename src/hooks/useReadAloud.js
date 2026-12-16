"use client";

import { useCallback, useEffect, useState } from "react";

export function useReadAloud() {
  const [status, setStatus] = useState("idle"); // idle | speaking | paused
  const [activeId, setActiveId] = useState(null);

  const isSupported =
    typeof window !== "undefined" &&
    "speechSynthesis" in window &&
    typeof window.SpeechSynthesisUtterance === "function";

  const stop = useCallback(() => {
    if (isSupported) {
      window.speechSynthesis.cancel();
    }
    setStatus("idle");
    setActiveId(null);
  }, [isSupported]);

  const speak = useCallback(
    (id, text) => {
      if (!isSupported || !text) return false;
      window.speechSynthesis.cancel();

      const utterance = new window.SpeechSynthesisUtterance(String(text));
      utterance.onend = () => {
        setStatus("idle");
        setActiveId(null);
      };
      utterance.onerror = () => {
        setStatus("idle");
        setActiveId(null);
      };

      setActiveId(id);
      setStatus("speaking");
      window.speechSynthesis.speak(utterance);
      return true;
    },
    [isSupported]
  );

  const pause = useCallback(() => {
    if (!isSupported || status !== "speaking") return;
    window.speechSynthesis.pause();
    setStatus("paused");
  }, [isSupported, status]);

  const resume = useCallback(() => {
    if (!isSupported || status !== "paused") return;
    window.speechSynthesis.resume();
    setStatus("speaking");
  }, [isSupported, status]);

  useEffect(() => {
    return () => {
      if (isSupported) {
        window.speechSynthesis.cancel();
      }
    };
  }, [isSupported]);

  return {
    isSupported,
    status,
    activeId,
    speak,
    pause,
    resume,
    stop,
  };
}
