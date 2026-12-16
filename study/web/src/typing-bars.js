// Pure helper for body.typing on touch screens: leaving a field during a tap waits for the tap to finish
// before bringing the bars back, so a button near the bottom does not move under the finger.

export function typingBars({ isField, active, setTyping, later }) {
  let down = false;
  const check = () => {
    if (!isField(active())) setTyping(false);
  };
  return {
    focusin(el) {
      if (isField(el)) setTyping(true);
    },
    focusout() {
      if (down) return;
      later(check, 60);
    },
    pointerdown() {
      down = true;
    },
    pointerup() {
      down = false;
      later(check, 300);
    },
  };
}
