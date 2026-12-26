import {
  ArrowLeftRight,
  Baby,
  Banknote,
  Briefcase,
  Bus,
  Car,
  Clapperboard,
  CreditCard,
  Dumbbell,
  Gift,
  GraduationCap,
  HeartPulse,
  House,
  Lamp,
  Landmark,
  PawPrint,
  Percent,
  PiggyBank,
  Plane,
  Plug,
  Receipt,
  Repeat,
  Shield,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  Tag,
  TrendingUp,
  Users,
  Utensils,
  Wallet,
  Wrench,
  type LucideIcon,
} from "lucide-react"

import { categoryName, cssColor, type CategoryIconName } from "@/domain/category-style"
import { cn } from "@/lib/cn"

import { useCategoryStyles } from "./store"

export const ICON_COMPONENTS: Record<CategoryIconName, LucideIcon> = {
  "arrow-left-right": ArrowLeftRight,
  baby: Baby,
  banknote: Banknote,
  briefcase: Briefcase,
  bus: Bus,
  car: Car,
  clapperboard: Clapperboard,
  "credit-card": CreditCard,
  dumbbell: Dumbbell,
  gift: Gift,
  "graduation-cap": GraduationCap,
  "heart-pulse": HeartPulse,
  house: House,
  lamp: Lamp,
  landmark: Landmark,
  "paw-print": PawPrint,
  percent: Percent,
  "piggy-bank": PiggyBank,
  plane: Plane,
  plug: Plug,
  receipt: Receipt,
  repeat: Repeat,
  shield: Shield,
  "shopping-bag": ShoppingBag,
  "shopping-cart": ShoppingCart,
  sparkles: Sparkles,
  tag: Tag,
  "trending-up": TrendingUp,
  users: Users,
  utensils: Utensils,
  wallet: Wallet,
  wrench: Wrench,
}

export function tint(color: string, percent = 14): string {
  return `color-mix(in oklab, ${color} ${percent}%, transparent)`
}

/** Round tinted icon for a category. Decorative: always pair with its name. */
export function CategoryIcon({
  category,
  className,
}: {
  category: string | null | undefined
  className?: string
}) {
  const { styleFor } = useCategoryStyles()
  const style = styleFor(category)
  const Icon = ICON_COMPONENTS[style.icon]
  const color = cssColor(style.color)
  return (
    <span
      aria-hidden="true"
      className={cn("inline-grid size-6 shrink-0 place-items-center rounded-full", className)}
      style={{ color, background: tint(color) }}
    >
      <Icon className="size-3.5" />
    </span>
  )
}

/** Icon plus name, for places where a category appears inline. */
export function CategoryName({
  category,
  className,
}: {
  category: string | null | undefined
  className?: string
}) {
  return (
    <span className={cn("inline-flex min-w-0 items-center gap-1.5 align-middle", className)}>
      <CategoryIcon category={category} className="size-5 [&>svg]:size-3" />
      <span className="truncate">{categoryName(category)}</span>
    </span>
  )
}
