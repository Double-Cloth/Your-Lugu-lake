import {
  ArrowRight,
  BookOpen,
  Compass,
  HelpCircle,
  Image,
  LogOut,
  Map,
  MapPin,
  Navigation,
  QrCode,
  RefreshCw,
  X,
} from "lucide-react";
import type { LucideProps } from "lucide-react";

const icons = {
  ArrowRight,
  BookOpen,
  Compass,
  Image,
  LogOut,
  Map,
  MapPin,
  Navigation,
  QrCode,
  RefreshCw,
  X,
};

export default function LucideIcon({ name, ...props }: LucideProps & { name: keyof typeof icons }) {
  const Icon = icons[name] || HelpCircle;
  return <Icon aria-hidden="true" {...props} />;
}
