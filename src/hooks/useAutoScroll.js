"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const BOTTOM_THRESHOLD_PX = 96;

/**
 * Automatically scrolls a chat viewport to the bottom while the user is near the bottom.
 * Avoids hijacking scroll position when the user scrolls up to read earlier messages.
 */
export function useAutoScroll(deps = []) {
  const containerRef = useRef(null);
  const isNearBottomRef = useRef(true);
  const [showScrollButton, setShowScrollButton] = useState(false);

  const handleScroll = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;

    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distanceFromBottom <= BOTTOM_THRESHOLD_PX;
    isNearBottomRef.current = nearBottom;
    setShowScrollButton(!nearBottom);
  }, []);

  const scrollToBottom = useCallback(({ force = false, behavior = "auto" } = {}) => {
    const el = containerRef.current;
    if (!el) return;

    if (force) {
      isNearBottomRef.current = true;
      setShowScrollButton(false);
    }

    if (force || isNearBottomRef.current) {
      el.scrollTo({
        top: el.scrollHeight,
        behavior,
      });
    }
  }, []);

  useEffect(() => {
    if (isNearBottomRef.current) {
      scrollToBottom({ behavior: "auto" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return {
    containerRef,
    handleScroll,
    scrollToBottom,
    showScrollButton,
  };
}
