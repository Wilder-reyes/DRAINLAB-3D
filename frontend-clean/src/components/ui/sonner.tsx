import { Toaster as Sonner } from "sonner";

export function Toaster() {
  return (
    <Sonner
      theme="light"
      position="bottom-center"
      offset={20}
      toastOptions={{
        classNames: {
          toast: "!glass !rounded-card !border-line !text-fg !font-sans !shadow-panel",
          description: "!text-muted",
          actionButton: "!btn-primary-gradient !text-[#04121A]",
        },
      }}
    />
  );
}
