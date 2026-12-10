import React, { useEffect } from "react";

function Modal({ open, onClose, children }) {
  useEffect(() => {
    // Chiude la modal con ESC
    const handleEsc = (e) => {
      if (e.key === "Escape") onClose();
    };
    if (open) {
      document.addEventListener("keydown", handleEsc);
    }
    return () => {
      document.removeEventListener("keydown", handleEsc);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="my-modal"
      style={{
        position: "fixed",
        top: 0, left: 0, right: 0, bottom: 0,
        background: "rgba(0,0,0,0.4)",
        display: "flex",
        justifyContent: "center",
        alignItems: "center",
        zIndex: 2000
      }}
      onClick={onClose}
    >
      <div
        className="modal-panel"
        onClick={e => e.stopPropagation()}
      >
        <button
          className="modal-close"
          onClick={onClose}
          title="Chiudi"
          aria-label="Chiudi"
        >
          ×
        </button>
        {children}
      </div>
    </div>
  );
}
export default Modal;
