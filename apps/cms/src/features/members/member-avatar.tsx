import { ImageOff } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@openten8/ui";

interface MemberAvatarProps {
  /** Minimal account shape — only the linked Roblox avatar URL is needed. */
  account: { imageUrl: string | null };
  name: string;
  size?: "sm" | "md" | "lg" | "xl";
}

/** Member avatar backed by the linked Roblox profile picture, with a universal placeholder. */
export function MemberAvatar({ account, name, size = "md" }: MemberAvatarProps) {
  return (
    <Avatar size={size}>
      {account.imageUrl ? <AvatarImage src={account.imageUrl} alt={name} /> : null}
      <AvatarFallback>
        <ImageOff className="size-1/2" aria-hidden />
      </AvatarFallback>
    </Avatar>
  );
}
