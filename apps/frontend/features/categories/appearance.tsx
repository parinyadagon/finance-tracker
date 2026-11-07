import { BadgeDollarSign, BriefcaseBusiness, Bus, ChartNoAxesCombined, CircleEllipsis, Gift, GraduationCap, HeartPulse, House, Landmark, Lightbulb, Popcorn, Receipt, RotateCcw, ShoppingBag, Sparkles, Utensils } from "lucide-react";
const icons = { "badge-dollar-sign": BadgeDollarSign, "briefcase-business": BriefcaseBusiness, bus: Bus,
  "chart-no-axes-combined": ChartNoAxesCombined, "circle-ellipsis": CircleEllipsis, gift: Gift,
  "graduation-cap": GraduationCap, "heart-pulse": HeartPulse, house: House, landmark: Landmark,
  lightbulb: Lightbulb, popcorn: Popcorn, receipt: Receipt, "rotate-ccw": RotateCcw, "shopping-bag": ShoppingBag, sparkles: Sparkles, utensils: Utensils };
export const iconNames: Record<string, string> = { "badge-dollar-sign": "เงิน", "briefcase-business": "งาน", bus: "เดินทาง", "chart-no-axes-combined": "การลงทุน", "circle-ellipsis": "อื่น ๆ", gift: "ของขวัญ", "graduation-cap": "การศึกษา", "heart-pulse": "สุขภาพ", house: "บ้าน", landmark: "ธนาคาร", lightbulb: "สาธารณูปโภค", popcorn: "ความบันเทิง", receipt: "ใบเสร็จ", "rotate-ccw": "คืนเงิน", "shopping-bag": "ซื้อของ", sparkles: "พิเศษ", utensils: "อาหาร" };
export const colorNames: Record<string, string> = { "#0891B2": "ฟ้า", "#0D9488": "เขียวอมฟ้า", "#16A34A": "เขียว", "#2563EB": "น้ำเงิน", "#475569": "เทาเข้ม", "#4F46E5": "คราม", "#737373": "เทา", "#7C3AED": "ม่วง", "#9333EA": "ม่วงเข้ม", "#B45309": "น้ำตาล", "#CA8A04": "เหลือง", "#DB2777": "ชมพู", "#DC2626": "แดง", "#EA580C": "ส้ม" };
export function CategoryIcon({ icon }: IconProps) {
  const Icon = Object.hasOwn(icons, icon) ? icons[icon as keyof typeof icons] : CircleEllipsis;
  return <Icon aria-hidden="true" className="size-5 shrink-0" />;
}
type IconProps = { icon: string };
