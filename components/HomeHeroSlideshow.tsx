"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowRight, ChevronDown, ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";

const SLIDE_DURATIONS = [12000, 8000] as const;

export default function HomeHeroSlideshow({ currentHero }: { currentHero: ReactNode }) {
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);

  const showPrevious = () => setActive((current) => (current - 1 + SLIDE_DURATIONS.length) % SLIDE_DURATIONS.length);
  const showNext = () => setActive((current) => (current + 1) % SLIDE_DURATIONS.length);

  useEffect(() => {
    if (paused) return;
    const timer = window.setTimeout(() => {
      setActive((current) => (current + 1) % SLIDE_DURATIONS.length);
    }, SLIDE_DURATIONS[active]);
    return () => window.clearTimeout(timer);
  }, [active, paused]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (active !== 0) {
      video.pause();
      return;
    }

    const playVideo = () => {
      video.play().catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        console.error("Unable to play the homepage hero video:", error);
      });
    };
    video.addEventListener("canplay", playVideo, { once: true });
    playVideo();

    return () => video.removeEventListener("canplay", playVideo);
  }, [active]);

  const slides = [
    <div key="video" className="absolute inset-0 flex items-center">
      <video
        ref={videoRef}
        autoPlay
        muted
        loop
        playsInline
        preload="auto"
        defaultMuted
        aria-hidden="true"
        className="absolute inset-0 z-0 block h-full w-full object-cover"
      >
        <source src="/videos/hero-video.mp4" type="video/mp4" />
        <source src="/videos/hero-video.webm" type="video/webm" />
      </video>
      <div className="homepage-video-overlay pointer-events-none absolute inset-0 z-[1]" aria-hidden="true" />
      <div className="relative z-10 w-full px-[clamp(20px,8%,110px)] py-[84px]">
        <div className="max-w-[880px]">
          <p className="eyebrow mb-[18px] text-[15px] tracking-[0.8px] text-[#ff6b7d] before:hidden">
            Hasani Munawarah Exchange
          </p>
          <h1 className="text-[clamp(34px,5vw,64px)] font-bold leading-[1.15] tracking-tight text-white [text-shadow:4px_4px_12px_rgba(0,0,0,0.45)]">
            Better rates for<br />every currency,<br />everywhere you go
          </h1>
          <p className="mb-[30px] mt-[22px] max-w-[620px] text-[clamp(16px,2vw,20px)] leading-[1.55] text-[#eaf1ff] [text-shadow:2px_2px_8px_rgba(0,0,0,0.45)]">
            Fast, transparent and trusted since 1991 – at 50+ locations nationwide.
          </p>
          <a href="/rates" className="btn-red !px-6 !py-4">
            Check Rates <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </a>
        </div>
      </div>
      <a
        href="#hme-story"
        className="absolute bottom-[154px] left-1/2 z-10 flex -translate-x-1/2 flex-col items-center whitespace-nowrap text-[15px] text-white transition hover:text-white md:bottom-[92px]"
      >
        Scroll Down
        <ChevronDown className="homepage-scroll-arrow mt-2 h-4 w-[26px]" aria-hidden="true" />
      </a>
    </div>,
    <div key="current-hero" className="absolute inset-0">
      {currentHero}
    </div>,
  ];

  return (
    <section
      className="relative isolate min-h-[800px] overflow-hidden bg-navy-deep text-white sm:min-h-[820px] md:min-h-[max(700px,100svh)] xl:min-h-[max(720px,100svh)]"
      onKeyDown={(event) => {
        if (event.key === "ArrowLeft") showPrevious();
        if (event.key === "ArrowRight") showNext();
      }}
      tabIndex={0}
      role="region"
      aria-roledescription="carousel"
      aria-label="Homepage banner"
    >
      {slides.map((slide, index) => (
        <div
          key={index}
          className="homepage-slideshow-slide absolute inset-0 transition-opacity duration-[900ms] ease-in-out"
          style={{
            opacity: active === index ? 1 : 0,
            pointerEvents: active === index ? "auto" : "none",
            zIndex: active === index ? 2 : 1,
          }}
          aria-hidden={active !== index}
          inert={active !== index}
        >
          {slide}
        </div>
      ))}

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
          {slides.map((_, index) => (
            <button
              key={index}
              type="button"
              role="tab"
              aria-selected={active === index}
              aria-label={`Show slide ${index + 1}`}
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
      <p className="sr-only" aria-live="polite">Slide {active + 1} of {slides.length}</p>
    </section>
  );
}
