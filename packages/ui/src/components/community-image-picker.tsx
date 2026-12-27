import * as React from "react";
import { sensitiveImageScopes, type ImageScope } from "@openten8/types";

import { IMAGE_ASPECTS, type ImageAspect } from "./image-cropper";
import { ScopedImagePicker } from "./scoped-image-picker";

/**
 * The frame each scope's image is actually displayed in, and so the crop it gets
 * on upload. `cad_map` and `general` are deliberately absent: a live-map base
 * image must not be cropped (its calibration is tied to the whole image), and a
 * general-purpose upload has no frame to crop to.
 */
const SCOPE_ASPECTS: Partial<Record<ImageScope, ImageAspect>> = {
  community_brand: IMAGE_ASPECTS.square,
  department_icon: IMAGE_ASPECTS.square,
  rank_icon: IMAGE_ASPECTS.square,
  character_photo: IMAGE_ASPECTS.square,
  record_image: IMAGE_ASPECTS.square
};

const SCOPE_TITLES: Record<ImageScope, string> = {
  community_brand: "Choose a brand image",
  department_icon: "Choose a department icon",
  rank_icon: "Choose rank insignia",
  cad_map: "Choose a base map",
  character_photo: "Upload a photo",
  record_image: "Upload an image",
  general: "Choose an image"
};

/**
 * The scoped-image endpoints this control needs from an app's `api` client. Kept
 * structural so ui stays free of any app import: each app passes its own `api`,
 * whose methods match these shapes. `listScopedImages` is optional — apps that
 * only edit sensitive (upload-only) scopes don't provide it.
 */
export interface CommunityImageApi {
  uploadImageDetailed: (file: File) => Promise<{ url: string; key: string | null }>;
  registerScopedImage: (input: {
    scope: ImageScope;
    url: string;
    cdnKey: string | null;
    subjectType: string | null;
    subjectId: string | null;
    fieldKey: string | null;
  }) => Promise<unknown>;
  listScopedImages?: (scope: ImageScope) => Promise<{
    images: { id: string; url: string; label: string | null }[];
    defaults: { id: string; url: string; label: string | null }[];
  }>;
}

export interface CommunityImagePickerProps {
  /** The app's API client (upload → register → browse). */
  api: CommunityImageApi;
  scope: ImageScope;
  value: string | null;
  onChange: (url: string | null) => void;
  /** Context for sensitive/entity-bound images (e.g. a character photo). */
  subjectType?: string | null;
  subjectId?: string | null;
  fieldKey?: string | null;
  disabled?: boolean;
  previewClassName?: string;
  title?: string;
  /**
   * Crop aspect, overriding the scope's default. Needed where one scope feeds two
   * differently-shaped fields — a community's logo and banner are both
   * `community_brand`, but one is a tile and the other a strip.
   */
  aspect?: ImageAspect;
}

/**
 * Scoped image picker wired to a community's media library: it injects the app's
 * `api` (upload → register → browse) into the shared `ScopedImagePicker`. Reusable
 * non-sensitive scopes get the full Upload / Choose existing / Defaults picker;
 * sensitive scopes (`character_photo`/`record_image`) stay upload-only so they never
 * leak into a reusable picker, but uploads are still registered (for the owner media
 * library).
 */
export function CommunityImagePicker({
  api,
  scope,
  value,
  onChange,
  subjectType = null,
  subjectId = null,
  fieldKey = null,
  disabled,
  previewClassName,
  title,
  aspect
}: CommunityImagePickerProps) {
  const browsable = !sensitiveImageScopes.includes(scope);
  const listScopedImages = api.listScopedImages;
  const canBrowse = browsable && Boolean(listScopedImages);

  const browse = React.useCallback(async () => {
    const data = await listScopedImages!(scope);
    return {
      images: data.images.map((image) => ({ id: image.id, url: image.url, label: image.label })),
      defaults: data.defaults.map((asset) => ({ id: asset.id, url: asset.url, label: asset.label }))
    };
  }, [listScopedImages, scope]);

  const onRegister = React.useCallback(
    async ({ url, key }: { url: string; key: string | null }) => {
      await api.registerScopedImage({
        scope,
        url,
        cdnKey: key,
        subjectType,
        subjectId,
        fieldKey
      });
    },
    [api, scope, subjectType, subjectId, fieldKey]
  );

  return (
    <ScopedImagePicker
      value={value}
      onChange={onChange}
      upload={api.uploadImageDetailed}
      browse={canBrowse ? browse : undefined}
      onRegister={onRegister}
      browsable={browsable}
      disabled={disabled}
      previewClassName={previewClassName}
      title={title ?? SCOPE_TITLES[scope]}
      aspect={aspect ?? SCOPE_ASPECTS[scope]}
    />
  );
}
