import { useEffect, useRef } from "react";

export function HoverFrame({
  targetSelector,
  hideOnScroll = false,
}: {
  targetSelector: string;
  /** 列表自身是滚动容器时，滚动即收起外框，避免它停在旧坐标。 */
  hideOnScroll?: boolean;
}) {
  const frameRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const frame = frameRef.current;
    const host = frame?.parentElement;
    if (!frame || !host) return;

    let activeItem: HTMLElement | null = null;

    const positionFrame = (item: HTMLElement) => {
      // 用布局坐标对齐，避免把弹层入场缩放或宿主滚动算进外框的位置。
      let x = item.offsetLeft;
      let y = item.offsetTop;
      let parent = item.offsetParent;
      while (parent instanceof HTMLElement && parent !== host) {
        x += parent.offsetLeft + parent.clientLeft - parent.scrollLeft;
        y += parent.offsetTop + parent.clientTop - parent.scrollTop;
        parent = parent.offsetParent;
      }

      const { offsetWidth, offsetHeight } = item;
      const { borderRadius } = getComputedStyle(item);
      frame.style.transform = `translate(${x}px, ${y}px)`;
      frame.style.width = `${offsetWidth}px`;
      frame.style.height = `${offsetHeight}px`;
      frame.style.borderRadius = borderRadius;
    };

    const setItem = (item: HTMLElement | null) => {
      if (item === activeItem) return;
      if (activeItem) observer.unobserve(activeItem);
      activeItem = item;
      if (item) {
        // 首次进入时直接对齐，切换目标时从外框当前位置继续滑动。
        frame.toggleAttribute(
          "data-sliding",
          Number(getComputedStyle(frame).opacity) > 0,
        );
        positionFrame(item);
        observer.observe(item);
      }
      frame.toggleAttribute("data-active", Boolean(item));
    };

    const observer = new ResizeObserver(() => {
      if (!activeItem) return;
      if (host.contains(activeItem) && activeItem.matches(targetSelector)) {
        positionFrame(activeItem);
      } else {
        setItem(null);
      }
    });

    function handlePointerOver(event: PointerEvent) {
      const item =
        event.pointerType === "mouse" && event.target instanceof Element
          ? event.target.closest<HTMLElement>(targetSelector)
          : null;
      setItem(item?.closest(".hover-frame-host") === host ? item : null);
    }

    const hideFrame = () => setItem(null);
    observer.observe(host);
    host.addEventListener("pointerover", handlePointerOver);
    host.addEventListener("pointerleave", hideFrame);
    host.addEventListener("dragstart", hideFrame);
    if (hideOnScroll) host.addEventListener("scroll", hideFrame, true);

    return () => {
      observer.disconnect();
      host.removeEventListener("pointerover", handlePointerOver);
      host.removeEventListener("pointerleave", hideFrame);
      host.removeEventListener("dragstart", hideFrame);
      if (hideOnScroll) host.removeEventListener("scroll", hideFrame, true);
    };
  }, [targetSelector, hideOnScroll]);

  return <div ref={frameRef} className="hover-frame" aria-hidden="true" />;
}
