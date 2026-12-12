import {
	LIST_DENSITY,
	listRowHeight,
	tuneListDensity,
	useListDensity,
} from "@/stores/list-density/store";
import styles from "./ListDensityTuner.module.css";

const PRESETS = [
	{ name: "Dense", coverHeight: 48, rowPadding: 6 },
	{ name: "Old table", coverHeight: 64, rowPadding: 8 },
	{ name: "PR", coverHeight: 96, rowPadding: 9 },
];

/** Development builds only: sliders for the list view's cover size. */
export const ListDensityTuner = () => {
	const density = useListDensity();
	return (
		<div className={styles.panel}>
			<label className={styles.field}>
				<span>Cover</span>
				<input
					type="range"
					min={24}
					max={128}
					value={density.coverHeight}
					onChange={(event) =>
						tuneListDensity({ coverHeight: event.currentTarget.valueAsNumber })
					}
				/>
				<output>{density.coverHeight}px</output>
			</label>
			<label className={styles.field}>
				<span>Padding</span>
				<input
					type="range"
					min={0}
					max={24}
					value={density.rowPadding}
					onChange={(event) =>
						tuneListDensity({ rowPadding: event.currentTarget.valueAsNumber })
					}
				/>
				<output>{density.rowPadding}px</output>
			</label>
			<div className={styles.footer}>
				<span>Row {listRowHeight(density)}px</span>
				{PRESETS.map(({ name, ...preset }) => (
					<button
						key={name}
						type="button"
						onClick={() => tuneListDensity(preset)}
					>
						{name}
					</button>
				))}
				<button type="button" onClick={() => tuneListDensity(LIST_DENSITY)}>
					Reset
				</button>
			</div>
		</div>
	);
};
