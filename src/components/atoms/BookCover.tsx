import clsx from "clsx";
import {
	type CSSProperties,
	type HTMLAttributes,
	memo,
	type ReactEventHandler,
	useMemo,
} from "react";
import type { CoverColors } from "@/bindings";
import { coverPlaceholder } from "@/lib/cover-placeholder";
import { useCoverImage } from "@/lib/hooks/use-cover-image";
import styles from "./BookCover.module.css";
import { FinishedSeal, type FinishedSealProps } from "./FinishedSeal";
import { PlaceholderCover } from "./placeholder-cover/PlaceholderCover";

export const COVER_SHELF_HEIGHT = 230;

export interface BookCoverProps extends HTMLAttributes<HTMLDivElement> {
	src?: string | null;
	title?: string;
	alt?: string;
	authors?: string;
	/** The title comes from an import that is still under review. */
	provisional?: boolean;
	sizeHint?: { width: number; height: number };
	/** Palette and ThumbHash painted behind the image until it decodes. */
	coverColors?: CoverColors | null;
	maxHeight?: number | string;
	selected?: boolean;
	finished?: boolean;
	/** A finished book's check, over the cover's corner, at this size. */
	seal?: FinishedSealProps["size"];
	loading?: boolean;
	exit?: "added" | "skipped";
	/**
	 * Draw the cover as a flat page, without the binding crease: a book whose
	 * only format is PDF, whose cover is its first page (`isPdfOnly`).
	 */
	flat?: boolean;
	onImageError?: ReactEventHandler<HTMLImageElement>;
}

export const BookCover = memo(function BookCover({
	src,
	...props
}: BookCoverProps) {
	return <BookCoverContent key={src ?? "fallback"} src={src} {...props} />;
});

const BookCoverContent = ({
	src,
	title = "",
	alt = title,
	authors = "",
	provisional = false,
	sizeHint,
	coverColors,
	maxHeight = COVER_SHELF_HEIGHT,
	selected = false,
	finished = false,
	seal,
	loading = false,
	exit,
	flat = false,
	onImageError,
	className,
	style,
	children,
	...props
}: BookCoverProps) => {
	const { imageSrc, imageRef, loaded, wasCached, size, onLoad, onError } =
		useCoverImage(src, sizeHint, onImageError);
	// Painted behind the image: it shows until the cover decodes over it.
	// Skipped when this URL already loaded in the current session.
	const placeholder = useMemo(
		() => (wasCached ? undefined : coverPlaceholder(coverColors)),
		[wasCached, coverColors],
	);
	const heightLimit =
		typeof maxHeight === "number" ? `${maxHeight}px` : maxHeight;
	const ratio = size ? size.width / size.height : 2 / 3;
	return (
		<div
			{...props}
			className={clsx(
				styles.cover,
				exit && styles.leaving,
				exit === "added" && styles.added,
				exit === "skipped" && styles.skipped,
				className,
			)}
			data-selected={selected || undefined}
			data-loading={loading || undefined}
			data-finished={finished || undefined}
			data-fallback={!imageSrc || undefined}
			data-flat={flat || undefined}
			data-interactive={
				Boolean(props.onClick || props.onPointerDown) || undefined
			}
			style={
				{
					...style,
					width: `min(100%, ${size ? `${size.width}px, ` : ""}calc(${heightLimit} * ${ratio}))`,
					aspectRatio: String(ratio),
					"--cover-max-height": heightLimit,
				} as CSSProperties
			}
		>
			<div
				className={styles.surface}
				data-placeholder={!loading && imageSrc && placeholder ? "" : undefined}
				style={!loading && imageSrc ? placeholder : undefined}
			>
				{!loading && (
					<>
						{children ??
							(imageSrc ? (
								<img
									ref={imageRef}
									className={styles.image}
									data-loaded={loaded || undefined}
									src={imageSrc}
									alt={alt}
									width={sizeHint?.width}
									height={sizeHint?.height}
									decoding="async"
									draggable={false}
									onError={onError}
									onLoad={onLoad}
								/>
							) : (
								<PlaceholderCover
									title={title}
									authors={authors}
									showTitle={!provisional && title.trim().length > 0}
								/>
							))}
						{!flat && (
							<>
								<span className={styles.spine} aria-hidden="true" />
								<span className={styles.edges} aria-hidden="true" />
							</>
						)}
						<span className={styles.readOverlay} aria-hidden="true" />
					</>
				)}
			</div>
			{seal && <FinishedSeal size={seal} />}
		</div>
	);
};
