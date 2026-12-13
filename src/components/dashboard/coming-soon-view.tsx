import { Box, Settings2, ShoppingBag, Sparkles, Users } from "lucide-react";
import { requireAdmin } from "@/lib/auth/guards";

export type ComingSoonSection = "Orders" | "Inventory" | "Customers" | "Settings";

const SECTION_META: Record<
  ComingSoonSection,
  { description: string; phaseLabel: string; icon: typeof ShoppingBag }
> = {
  Orders: {
    description: "A calm place to keep every order moving.",
    phaseLabel: "Scheduled for Phase 6",
    icon: ShoppingBag,
  },
  Inventory: {
    description: "A clear view of what is on the shelf, movement history, and what needs a restock.",
    phaseLabel: "Scheduled for Phase 4",
    icon: Box,
  },
  Customers: {
    description: "Get to know the people who make your store special.",
    phaseLabel: "Scheduled for Phase 6",
    icon: Users,
  },
  Settings: {
    description: "Storefront brand, payments, and shipping configuration.",
    phaseLabel: "Scheduled for Phases 5–8",
    icon: Settings2,
  },
};

export async function ProtectedComingSoonView({ view }: { view: ComingSoonSection }) {
  await requireAdmin();
  return <ComingSoonView view={view} />;
}

export function ComingSoonView({ view }: { view: ComingSoonSection }) {
  const { description, phaseLabel, icon: Icon } = SECTION_META[view];

  return (
    <div className="empty-view">
      <div className="eyebrow">
        <span className="eyebrow-line" /> MAISON LOOM ADMIN
      </div>
      <div className="empty-view-icon">
        <Icon size={22} />
      </div>
      <h1>
        {view} <em>are taking shape.</em>
      </h1>
      <p>{description}</p>
      <span className="coming-soon-tag">
        <Sparkles size={13} /> {phaseLabel}
      </span>
    </div>
  );
}
