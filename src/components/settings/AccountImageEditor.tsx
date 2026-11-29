import { t, useLocale } from "@/i18n/locale";
import { Message } from "@/i18n/Message";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { ImageUp } from "lucide-react";
import {
  uploadAccountImage,
  removeAccountImage,
} from "../../api/accountManagementClient";
import {
  decodeIconImage,
  encodeIconFromCrop,
  MAX_CROP_SOURCE_BYTES,
  isCropTargetType,
} from "../iconUpload/iconPipeline";
import type { SquareCrop } from "../iconUpload/cropGeometry";
const IconCropDialog = lazy(() => import("../iconUpload/IconCropDialog"));

export default function AccountImageEditor({
  image,
  name,
  onChanged,
}: {
  image?: string | null;
  name: string;
  onChanged: () => void;
}) {
  useLocale();
  const [current, setCurrent] = useState(image);
  const [crop, setCrop] = useState<{
    file: File;
    url: string;
    id: number;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const picker = useRef<HTMLInputElement>(null);
  const feedback = useRef<HTMLDivElement | null>(null);
  const sequence = useRef(0);
  const inflight = useRef(false);
  useEffect(() => setCurrent(image), [image]);
  // After the crop dialog closes, the saved notice / error sits under the
  // buttons — off-screen on a phone. Bring it into view instead of leaving the
  // person to wonder whether anything happened. (jsdom has no scrollIntoView.)
  useEffect(() => {
    if (crop || (!notice && !error)) return;
    const node = feedback.current;
    if (node && typeof node.scrollIntoView === "function") {
      node.scrollIntoView({ block: "nearest" });
    }
  }, [crop, notice, error]);
  useEffect(
    () => () => {
      sequence.current++;
    },
    [],
  );
  useEffect(() => {
    const url = crop?.url;
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [crop?.url]);
  async function upload(file: File) {
    const saved = await uploadAccountImage(file);
    setCurrent(saved.image);
    setNotice("Profile picture saved.");
    onChanged();
  }
  async function run(action: () => Promise<void>) {
    if (inflight.current) return;
    inflight.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : t("Couldn’t save your picture. Try again."),
      );
    } finally {
      inflight.current = false;
      setBusy(false);
    }
  }
  function pick(file?: File) {
    if (!file || busy || crop) return;
    setError("");
    setNotice("");
    if (file.type === "image/gif") {
      if (file.size > 256 * 1024) {
        setError(t("Choose a GIF under 256 KB."));
        return;
      }
      void run(() => upload(file));
      return;
    }
    if (!isCropTargetType(file.type)) {
      setError(t("Choose a PNG, JPEG, WebP or GIF picture."));
      return;
    }
    if (file.size > MAX_CROP_SOURCE_BYTES) {
      setError(t("Choose a picture under 20 MB."));
      return;
    }
    setCrop({ file, url: URL.createObjectURL(file), id: ++sequence.current });
  }
  async function confirm(bounds: SquareCrop) {
    const request = crop;
    if (!request) return;
    await run(async () => {
      const decoded = await decodeIconImage(request.file);
      let file: File;
      try {
        file = await encodeIconFromCrop(
          {
            image: decoded.image,
            width: decoded.width,
            height: decoded.height,
          },
          bounds,
        );
      } finally {
        decoded.cleanup();
      }
      if (sequence.current !== request.id) return;
      await upload(file);
      setCrop(null);
    });
  }
  return (
    <div className="account-picture-editor">
      <div className="account-picture-preview">
        {current ? (
          <img src={current} alt={t("Your profile")} />
        ) : (
          <span aria-label={t("Default profile picture")}>
            {name.charAt(0).toUpperCase()}
          </span>
        )}
      </div>
      <div className="account-picture-controls">
        <strong><Message message={"Profile picture"} /></strong>
        <p><Message message={"Shown on the apps you share. Picture changes save immediately."} /></p>
        <input
          ref={picker}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          hidden
          onChange={(e) => {
            pick(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <div className="settings-inline-actions">
          <button
            type="button"
            className="settings-button"
            disabled={busy || !!crop}
            onClick={() => picker.current?.click()}
          >
            <ImageUp size={16} aria-hidden />
            {busy ? t("Saving…") : current ? t("Change picture") : t("Upload picture")}
          </button>
          {current && (
            <button
              type="button"
              className="settings-link"
              disabled={busy || !!crop}
              onClick={() =>
                void run(async () => {
                  await removeAccountImage();
                  setCurrent(null);
                  setNotice("Profile picture removed.");
                  onChanged();
                })
              }
            ><Message message={"Remove"} /></button>
          )}
        </div>
        <small><Message message={"PNG, JPEG or WebP · crop to fit. GIF up to 256 KB."} /></small>
        <div ref={feedback}>
          {notice && (
            <p className="settings-success" role="status">
              {notice}
            </p>
          )}
          {error && (
            <p className="settings-error" role="alert">
              {t(error)}
            </p>
          )}
        </div>
      </div>
      {crop && (
        <Suspense fallback={<p role="status"><Message message={"Opening picture editor…"} /></p>}>
          <IconCropDialog
            subject="profile picture"
            imageUrl={crop.url}
            fileName={crop.file.name}
            confirming={busy}
            error={error || undefined}
            onConfirm={(bounds) => void confirm(bounds)}
            onCancel={() => {
              sequence.current++;
              setCrop(null);
            }}
          />
        </Suspense>
      )}
    </div>
  );
}
