import React, { useEffect, useRef, useState } from 'react';

/**
 * A button that asks for confirmation inside the page: the first click turns
 * it into "question · Sì · No". Browser dialogs (window.confirm) are avoided
 * on purpose: once someone ticks "prevent this page from creating dialogs",
 * confirm() returns false silently and the button looks broken.
 * The question goes away by itself after a few seconds.
 */
export default function ConfirmButton({ question, onConfirm, children, className = '', title, ...rest }) {
  const [asking, setAsking] = useState(false);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  const ask = () => {
    setAsking(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setAsking(false), 10000);
  };
  const answer = (yes) => {
    clearTimeout(timer.current);
    setAsking(false);
    if (yes) onConfirm();
  };

  if (!asking) {
    return (
      <button type="button" className={className} title={title} onClick={ask} {...rest}>
        {children}
      </button>
    );
  }
  return (
    <span className="confirm-inline" role="group" aria-label={question}>
      <span className="confirm-question">{question}</span>
      <button type="button" className="confirm-yes" onClick={() => answer(true)} autoFocus>Sì</button>
      <button type="button" className="ghost" onClick={() => answer(false)}>No</button>
    </span>
  );
}
