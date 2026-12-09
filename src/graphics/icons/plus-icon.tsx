import * as React from 'react';

/////
/////

// https://lucide.dev/icons/plus

/** Lucide plus icon — stroke only, no fill. */
export const PlusIcon = (props: React.SVGProps<SVGSVGElement>) => (
	<svg
		xmlns="http://www.w3.org/2000/svg"
		width="1em"
		height="1em"
		viewBox="0 0 24 24"
		fill="none"
		stroke="currentColor"
		strokeWidth="2"
		strokeLinecap="round"
		strokeLinejoin="round"
		{...props}
	>
		<path d="M5 12h14" />
		<path d="M12 5v14" />
	</svg>
);
