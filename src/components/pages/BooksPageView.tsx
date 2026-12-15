import type { ReactNode } from "react";
import {
	BookDetailsDrawer,
	type BookDetailsDrawerProps,
} from "@/components/organisms/BookDrawer";
import styles from "./Books.module.css";

export interface BooksPageViewProps {
	header: ReactNode;
	shelfSheet: ReactNode;
	deleteShelfDialog: ReactNode;
	results: ReactNode;
	contentEdge: ReactNode;
	drawer: Omit<BookDetailsDrawerProps, "className">;
	contextMenu: ReactNode;
	bulkBar: ReactNode;
	mobileUndoBar: ReactNode;
	bulkEditDialog: ReactNode;
	deleteBooksDialogs: ReactNode;
}

/** The books page's layout shell: header, results, drawer and overlays. */
export const BooksPageView = ({
	header,
	shelfSheet,
	deleteShelfDialog,
	results,
	contentEdge,
	drawer,
	contextMenu,
	bulkBar,
	mobileUndoBar,
	bulkEditDialog,
	deleteBooksDialogs,
}: BooksPageViewProps) => (
	<div className={styles.page} data-owns-scroll>
		{header}
		{shelfSheet}
		{deleteShelfDialog}
		{results}
		{/* With no grid to set it, the page keeps the grid's content edge,
		    so the header doesn't jump when nothing matches. */}
		{contentEdge}
		<BookDetailsDrawer {...drawer} className={styles.drawer} />
		{contextMenu}
		{bulkBar}
		{mobileUndoBar}
		{bulkEditDialog}
		{deleteBooksDialogs}
	</div>
);
