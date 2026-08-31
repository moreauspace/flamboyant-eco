import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { overlayDismissProps } from '../../utils/overlayDismiss';

interface ModalProps {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}

const Modal: React.FC<ModalProps> = ({ title, onClose, children }) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  return createPortal(
    <div className="jp-modal-backdrop" {...overlayDismissProps(onClose)} role="presentation">
      <div
        className="jp-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="jp-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="jp-modal-header">
          <h2 id="jp-modal-title" className="jp-modal-title">
            {title}
          </h2>
          <button type="button" className="jp-icon-btn" onClick={onClose} aria-label="Tutup">
            ×
          </button>
        </div>
        <div className="jp-modal-body">{children}</div>
      </div>
    </div>,
    document.body,
  );
};

export default Modal;
