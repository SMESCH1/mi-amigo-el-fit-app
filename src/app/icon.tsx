import { appIconResponse } from "@/ui/app-icon";

export const size = { width: 512, height: 512 };
export const contentType = "image/png";

export default function Icon() {
  return appIconResponse(size.width);
}
