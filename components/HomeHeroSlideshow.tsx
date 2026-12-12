"use client";

import Image from "next/image";
import { useEffect, useRef, useState, type ReactNode, type TouchEvent } from "react";
import { ArrowRight, ChevronDown, ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import type { PageHeroSlide } from "@/lib/page-content";

const FALLBACK_SLIDES: PageHeroSlide[] = [
  {
    id: "fallback-video",
    type: "video",
    active: true,
    durationSeconds: 12,
    videoUrl: "/videos/hero-video.mp4",
    videoWebmUrl: "/videos/hero-video.webm",
    eyebrow: "Hasani Munawarah Exchange",
    title: "Better rates for\nevery currency,\neverywhere you go",
    lead: "Fast, transparent and trusted since 1991 – at 50+ locations nationwide.",
    buttonLabel: "Check Rates",
    buttonHref: "/rates",
    overlay: "strong",
    showScrollDown: true,
  },
  { id: "fallback-default", type: "default", active: true, durationSeconds: 8 },
];

function slideDuration(slide: PageHeroSlide) {
  const seconds = slide.durationSeconds ?? (slide.type === "video" ? 12 : 8);
  return seconds * 1000;
}

export default function HomeHeroSlideshow({
  slides,
  defaultHero,
}: {
  slides: PageHeroSlide[];
  defaultHero: ReactNode;
}) {
  const displayedSlides = slides.length > 0 ? slides : FALLBACK_SLIDES;
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const videoRefs = useRef<Array<HTMLVideoElement | null>>([]);
  const touchStartX = useRef<number | null>(null);
  const count = displayedSlides.length;

  const showPrevious = () => setActive((current) => (current - 1 + count) % count);
  const showNext = () => setActive((current) => (current + 1) % count);

  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const updatePreference = () => setReducedMotion(preference.matches);
    updatePreference();
    preference.addEventListener("change", updatePreference);
    return () => preference.removeEventListener("change", updatePreference);
  }, []);

  useEffect(() => {
    if (count <= 1 || paused || reducedMotion) return;
    const timer = window.setTimeout(() => {
      setActive((current) => (current + 1) % count);
    }, slideDuration(displayedSlides[active]));
    return () => window.clearTimeout(timer);
  }, [active, count, displayedSlides, paused, reducedMotion]);

  useEffect(() => {
    videoRefs.current.forEach((video, index) => {
      if (index !== active) video?.pause();
    });

    const video = videoRefs.current[active];
    if (!video) return;

    const playVideo = () => {
      video.play().catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        console.error("Unable to play the homepage hero video:", error);
      });
    };
    video.addEventListener("canplay", playVideo, { once: true });
    playVideo();

    return () => video.removeEventListener("canplay", playVideo);
  }, [active, displayedSlides]);

  const onTouchStart = (event: TouchEvent<HTMLElement>) => {
    touchStartX.current = event.touches[0]?.clientX ?? null;
  };
  const onTouchEnd = (event: TouchEvent<HTMLElement>) => {
    const start = touchStartX.current;
    const end = event.changedTouches[0]?.clientX;
    touchStartX.current = null;
    if (count <= 1 || start === null || end === undefined || Math.abs(end - start) < 45) return;
    if (end < start) showNext();
    else showPrevious();
  };

  return (
    <section
      className="relative isolate min-h-[800px] overflow-hidden bg-navy-deep text-white sm:min-h-[820px] md:min-h-[max(700px,100svh)] xl:min-h-[max(720px,100svh)]"
      onKeyDown={(event) => {
        if (count <= 1) return;
        if (event.key === "ArrowLeft") showPrevious();
        if (event.key === "ArrowRight") showNext();
      }}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
      tabIndex={0}
      role="region"
      aria-roledescription="carousel"
      aria-label="Homepage hero"
    >
      {displayedSlides.map((slide, index) => {
        const type = slide.type ?? "image";
        const isActive = active === index;
        return (
          <div
            key={slide.id || `${type}-${index}`}
            className="homepage-slideshow-slide absolute inset-0 transition-opacity duration-[900ms] ease-in-out"
            style={{
              opacity: isActive ? 1 : 0,
              pointerEvents: isActive ? "auto" : "none",
              zIndex: isActive ? 2 : 1,
            }}
            aria-hidden={!isActive}
            inert={!isActive}
          >
            {type === "default" ? (
              defaultHero
            ) : type === "image" ? (
              slide.image ? (
                <div className="absolute inset-0 bg-navy-deep">
                  <Image
                    src={slide.image}
                    alt={slide.imageAlt || ""}
                    fill
                    priority={index === 0}
                    sizes="100vw"
                    className="object-contain"
                  />
                </div>
              ) : null
            ) : (
              <div className="absolute inset-0 flex items-center">
                <video
                  ref={(element) => { videoRefs.current[index] = element; }}
                  autoPlay={isActive}
                  muted
                  loop
                  playsInline
                  preload="auto"
                  aria-hidden="true"
                  className="absolute inset-0 z-0 block h-full w-full object-cover"
                >
                  {slide.videoUrl && <source src={slide.videoUrl} type="video/mp4" />}
                  {slide.videoWebmUrl && <source src={slide.videoWebmUrl} type="video/webm" />}
                </video>
                {slide.overlay !== "none" && (
                  <div
                    className={`homepage-video-overlay homepage-video-overlay-${slide.overlay || "strong"} pointer-events-none absolute inset-0 z-[1]`}
                    aria-hidden="true"
                  />
                )}
                <div className="relative z-10 w-full px-[clamp(20px,8%,110px)] py-[84px]">
                  <div className="max-w-[880px]">
                    {slide.eyebrow && (
                      <p className="eyebrow mb-[18px] text-[15px] tracking-[0.8px] text-[#ff6b7d] before:hidden">
                        {slide.eyebrow}
                      </p>
                    )}
                    {slide.title && (
                      <h1 className="whitespace-pre-line text-[clamp(34px,5vw,64px)] font-bold leading-[1.15] tracking-tight text-white [text-shadow:4px_4px_12px_rgba(0,0,0,0.45)]">
                        {slide.title}
                      </h1>
                    )}
                    {slide.lead && (
                      <p className="mb-[30px] mt-[22px] max-w-[620px] whitespace-pre-line text-[clamp(16px,2vw,20px)] leading-[1.55] text-[#eaf1ff] [text-shadow:2px_2px_8px_rgba(0,0,0,0.45)]">
                        {slide.lead}
                      </p>
                    )}
                    {slide.buttonLabel && slide.buttonHref && (
                      <a href={slide.buttonHref} className="btn-red !px-6 !py-4">
                        {slide.buttonLabel} <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </a>
                    )}
                  </div>
                </div>
                {slide.showScrollDown && (
                  <a
                    href="#hme-story"
                    aria-label="Scroll down"
                    className="absolute bottom-[154px] left-1/2 z-10 flex -translate-x-1/2 flex-col items-center whitespace-nowrap text-[15px] text-white transition hover:text-white md:bottom-[92px]"
                  >
                    Scroll Down
                    <ChevronDown className="homepage-scroll-arrow mt-2 h-4 w-[26px]" aria-hidden="true" />
                  </a>
                )}
              </div>
            )}
          </div>
        );
      })}

      {count > 1 && (
        <div className="absolute bottom-[84px] left-1/2 z-20 flex -translate-x-1/2 items-center gap-3 md:bottom-[26px]" role="group" aria-label="Slideshow controls">
          <button
            type="button"
            onClick={showPrevious}
            aria-label="Previous slide"
            className="grid h-[42px] w-[42px] place-items-center rounded-full border border-white/35 bg-navy-deep/80 text-white backdrop-blur transition hover:bg-white/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            <ChevronLeft className="h-6 w-6" />
          </button>
          <button
            type="button"
            onClick={() => setPaused((current) => !current)}
            aria-label={paused ? "Play slideshow" : "Pause slideshow"}
            aria-pressed={paused}
            className="grid h-[42px] w-[42px] place-items-center rounded-full border border-white/35 bg-navy-deep/80 text-white backdrop-blur transition hover:bg-white/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            {paused ? <Play className="ml-0.5 h-4 w-4 fill-current" /> : <Pause className="h-4 w-4 fill-current" />}
          </button>
          <div className="flex items-center gap-2 rounded-full border border-white/25 bg-navy-deep/80 px-3 py-2.5 backdrop-blur" role="tablist" aria-label="Choose a slide">
            {displayedSlides.map((slide, index) => (
              <button
                key={slide.id || `dot-${index}`}
                type="button"
                role="tab"
                aria-selected={active === index}
                aria-label={`Show slide ${index + 1}${slide.title ? `: ${slide.title.replace(/\s+/g, " ")}` : ""}`}
                onClick={() => setActive(index)}
                className={`h-2.5 rounded-full transition-all duration-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white ${
                  active === index ? "w-[34px] bg-brand-red" : "w-2.5 bg-white/50 hover:bg-white/80"
                }`}
              />
            ))}
          </div>
          <button
            type="button"
            onClick={showNext}
            aria-label="Next slide"
            className="grid h-[42px] w-[42px] place-items-center rounded-full border border-white/35 bg-navy-deep/80 text-white backdrop-blur transition hover:bg-white/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            <ChevronRight className="h-6 w-6" />
          </button>
        </div>
      )}
      <p className="sr-only" aria-live="polite">
        Slide {active + 1} of {count}{displayedSlides[active]?.title ? `: ${displayedSlides[active].title}` : ""}
      </p>
    </section>
  );
}
