import { Link } from "@tanstack/react-router";
import type { AnchorHTMLAttributes } from "react";
import { placeNavigation } from "@/lib/navigation/place-navigation";
import type { RoutePlace } from "@/lib/shelves";

interface PlaceLinkProps
	extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> {
	/** The author, series, tag or publisher whose own page this opens. */
	place: RoutePlace;
}

/** A link to an author's, series', tag's or publisher's own page. */
export const PlaceLink = ({ place, ...props }: PlaceLinkProps) => {
	const target = placeNavigation(place);
	switch (target.to) {
		case "/authors/$authorId":
			return <Link {...props} to={target.to} params={target.params} />;
		case "/series/$seriesId":
			return <Link {...props} to={target.to} params={target.params} />;
		case "/tags/$tagId":
			return <Link {...props} to={target.to} params={target.params} />;
		case "/publishers/$publisherId":
			return <Link {...props} to={target.to} params={target.params} />;
	}
};
