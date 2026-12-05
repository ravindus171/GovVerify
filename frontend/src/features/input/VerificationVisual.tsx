import { Check, FileSearch, Landmark, MessageSquareText } from "lucide-react";
import { useTranslation } from "react-i18next";

export function VerificationVisual() {
  const { t } = useTranslation();
  return (
    <div className="verification-visual" aria-hidden="true">
      <div className="visual-orbit" />
      <div className="visual-connector" />
      <div className="visual-document">
        <div className="visual-document-head">
          <MessageSquareText size={22} strokeWidth={1.5} />
          <span className="visual-label">{t("text")}</span>
          <span className="visual-dot" />
        </div>
        <div className="visual-copy">
          <span className="visual-line" />
          <span className="visual-line medium" />
          <span className="visual-line private" />
          <span className="visual-line" />
        </div>
        <div className="visual-selection">
          <span className="visual-line medium" />
          <FileSearch size={19} />
        </div>
        <div className="visual-copy">
          <span className="visual-line medium" />
          <span className="visual-line short" />
        </div>
      </div>
      <div className="visual-source">
        <span className="visual-source-icon">
          <Landmark size={21} strokeWidth={1.5} />
        </span>
        <div>
          <span className="visual-label">{t("steps")}</span>
          <span className="visual-line" />
          <span className="visual-line medium" />
        </div>
        <span className="visual-check">
          <Check size={14} strokeWidth={2.5} />
        </span>
      </div>
      <div className="visual-lens">
        <FileSearch size={30} strokeWidth={1.5} />
      </div>
    </div>
  );
}
