import Browser from "webextension-polyfill";
import { Plus, Settings } from "lucide-react";
import toast from "react-hot-toast";
import { LOGO_URL } from "@/config";
import type { HeaderProps } from "../../types";

const headerButton =
  "flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-md border border-white/20 bg-white/10 transition-colors duration-200 hover:bg-white/15 focus-visible:outline-2";

const Header: React.FC<HeaderProps> = ({ currentConversationId, currentTitle, onNewChat }) => {
  const openSettings = () => {
    void Browser.runtime
      .openOptionsPage()
      .catch(() => toast.error("Couldn't open extension settings."));
  };

  return (
    <header className="z-10 flex shrink-0 items-center justify-between gap-3 border-b border-border bg-[rgba(10,10,10,0.7)] px-6 py-4 backdrop-blur-[3px]">
      <div className="min-w-9 flex-1">
        {!currentConversationId ? (
          <img
            src={LOGO_URL}
            alt="Waffy Logo"
            className="h-6 w-auto object-contain brightness-[1.2]"
          />
        ) : (
          <button type="button" className={headerButton} onClick={onNewChat} title="New Chat">
            <Plus className="w-5 h-5 stroke-white" />
          </button>
        )}
      </div>

      {currentConversationId && (
        <div
          className="min-w-0 truncate text-center text-base font-medium text-white"
          title={currentTitle}
        >
          {currentTitle}
        </div>
      )}

      <div className="flex flex-1 shrink-0 items-center justify-end">
        <button type="button" className={headerButton} title="Settings" onClick={openSettings}>
          <Settings className="w-5 h-5 stroke-white" />
        </button>
      </div>
    </header>
  );
};

export default Header;
