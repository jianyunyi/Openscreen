import { Film } from "lucide-react";
import React, { useState } from "react";

interface ResilientImageProps {
	src: string;
	alt: string;
	className?: string;
	priority?: boolean;
	style?: React.CSSProperties;
}

export const ResilientImage: React.FC<ResilientImageProps> = React.memo(
	({ src, alt, className = "", priority = false, style }) => {
		const [failed, setFailed] = useState(false);
		const [loaded, setLoaded] = useState(false);

		if (failed) {
			return (
				<div
					className={`flex flex-col items-center justify-center bg-gradient-to-br from-[#101820] via-[#172630] to-[#0B1015] text-[#8B9BB0] ${className}`}
					style={style}
					role="img"
					aria-label={alt}
				>
					<Film className="h-6 w-6 text-[#619DB5]/70 mb-1.5" strokeWidth={1.5} />
					<span className="text-[11px] font-medium tracking-wide text-[#9DA8B6] px-2 text-center truncate max-w-full">
						{alt}
					</span>
				</div>
			);
		}

		return (
			<img
				src={src}
				alt={alt}
				loading={priority ? "eager" : "lazy"}
				decoding="async"
				referrerPolicy="no-referrer"
				onLoad={() => setLoaded(true)}
				onError={() => setFailed(true)}
				style={style}
				className={`transition-opacity duration-300 ease-out ${
					priority || loaded ? "opacity-100" : "opacity-0"
				} ${className}`}
			/>
		);
	},
);

ResilientImage.displayName = "ResilientImage";
