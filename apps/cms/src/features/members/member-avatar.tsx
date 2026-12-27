import { PersonAvatar } from "@open8/ui";

interface MemberAvatarProps {
  account: { imageUrl: string | null };
  name: string;
  size?: "sm" | "md" | "lg" | "xl";
}

export function MemberAvatar({ account, ...props }: MemberAvatarProps) {
  return <PersonAvatar src={account.imageUrl} {...props} />;
}
