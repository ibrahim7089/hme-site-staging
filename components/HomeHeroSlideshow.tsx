"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState, type TouchEvent } from "react";
import {
  ArrowDownToLine,
  ArrowRight,
  BadgeDollarSign,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Globe2,
  MapPin,
  Pause,
  Play,
  ShieldCheck,
  UsersRound,
} from "lucide-react";
import type { PageHeroSlide } from "@/lib/page-content";

const trustIcons = {
  shield: ShieldCheck,
  users: UsersRound,
  globe: Globe2,
};

const floatingIcons = {
  globe: Globe2,
  shield: ShieldCheck,
  badge: BadgeDollarSign,
};

function slideDuration(slide: PageHeroSlide) {
  return slide.durationSeconds ? slide.durationSeconds * 1000 : 0;
}

export default function HomeHeroSlideshow({
  slides,
}: {
  slides: PageHeroSlide[];
}) {
  const displayedSlides = slides;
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
              <section className="absolute inset-0 min-h-[800px] overflow-hidden bg-navy-deep text-white sm:min-h-[820px] md:min-h-[max(700px,100svh)] xl:min-h-[max(720px,100svh)]">
                <div className="hero-grid absolute inset-0 opacity-35" aria-hidden="true" />
                <div className="hero-premium-glow absolute inset-0" aria-hidden="true" />
                <div className="hero-wave hero-wave-back" aria-hidden="true" />
                <div className="hero-wave hero-wave-front" aria-hidden="true" />

                <svg
                  aria-hidden="true"
                  className="hero-network absolute left-[31%] top-[2%] z-[1] hidden h-[72%] w-[54%] opacity-25 md:block"
                  viewBox="0 0 760 520"
                  fill="none"
                >
                  <path d="M36 315C178 65 502 42 714 162" stroke="#BBD7FF" strokeWidth="1.2" />
                  <path d="M28 355C206 135 490 119 730 232" stroke="#BBD7FF" strokeWidth="1" />
                  <path d="M85 404C245 222 497 206 708 302" stroke="#BBD7FF" strokeWidth="0.8" />
                  <path d="M169 54C294 145 365 265 388 474" stroke="#BBD7FF" strokeWidth="0.8" />
                  <path d="M392 25C431 147 432 302 384 482" stroke="#BBD7FF" strokeWidth="0.8" />
                  <path d="M597 72C493 164 427 285 386 479" stroke="#BBD7FF" strokeWidth="0.8" />
                  {[
                    [36, 315],
                    [169, 54],
                    [388, 474],
                    [597, 72],
                    [714, 162],
                    [730, 232],
                  ].map(([cx, cy]) => (
                    <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="4" fill="#E7F1FF" />
                  ))}
                </svg>

                {slide.image && (
                  <Image
                    src={slide.image}
                    alt={slide.imageAlt || ""}
                    priority
                    quality={95}
                    width={1200}
                    height={1500}
                    sizes="(max-width: 767px) 88vw, (max-width: 1279px) 43vw, 39vw"
                    className="hero-person-static absolute bottom-0 right-[-18%] z-[4] h-[48%] w-auto max-w-none object-contain object-bottom sm:right-[-2%] sm:h-[51%] md:right-[-2%] md:h-[84%] lg:right-[2%] lg:h-[89%] xl:right-[6%] xl:h-[92%]"
                  />
                )}

                <div className="wrap relative z-10 flex min-h-[800px] items-start pt-[126px] pb-[400px] sm:min-h-[820px] sm:pb-[420px] md:min-h-[max(700px,100svh)] md:items-center md:pt-[96px] md:pb-[148px] xl:min-h-[max(720px,100svh)]">
                  <div className="hero-copy max-w-[640px] md:w-[51%] lg:w-[50%]">
                    {slide.title && (
                      <h1 className="hero-headline max-w-[9.5ch] whitespace-pre-line text-[clamp(45px,6.2vw,76px)] font-extrabold leading-[0.98] tracking-[-0.055em] [word-spacing:0.06em]">
                        {slide.title}
                      </h1>
                    )}
                    {slide.lead && (
                      <p className="mt-6 max-w-[535px] text-[15px] leading-relaxed text-white/80 sm:text-[17px]">
                        {slide.lead}
                      </p>
                    )}

                    <div className="mt-8 flex flex-wrap gap-3">
                      {slide.primaryButtonLabel && slide.primaryButtonHref && (
                        <a href={slide.primaryButtonHref} className="btn-red min-w-[190px]">
                          {slide.primaryButtonLabel}
                          <ArrowRight className="h-4 w-4" />
                        </a>
                      )}
                      {slide.secondaryButtonLabel && slide.secondaryButtonHref && (
                        <Link href={slide.secondaryButtonHref} className="btn-ghost min-w-[170px] backdrop-blur">
                          {slide.secondaryButtonLabel}
                          <MapPin className="h-4 w-4" />
                        </Link>
                      )}
                    </div>

                    {slide.trustCards && slide.trustCards.length > 0 && (
                      <ul
                        className="hero-assurance-rail mt-9 hidden w-[570px] grid-cols-3 overflow-hidden lg:grid xl:w-[650px]"
                        aria-label="Why customers trust HME"
                      >
                        {slide.trustCards.map((card) => {
                          const Icon = trustIcons[card.icon];
                          return (
                            <li
                              key={`${card.icon}-${card.title}`}
                              className="hero-assurance-item group relative flex min-h-[110px] min-w-0 flex-col items-center justify-center gap-3 px-[18px] py-4 text-center xl:px-5"
                            >
                              <span className="hero-assurance-seal grid h-11 w-11 flex-none place-items-center rounded-full">
                                <Icon className="h-5 w-5 text-[#D5E9FF]" strokeWidth={1.9} />
                              </span>
                              <b className="hero-assurance-title block font-display text-[14px] font-extrabold capitalize leading-[1.15] tracking-[-0.025em] text-white xl:text-[15px]">
                                {card.title}
                              </b>
                              <span
                                className="absolute bottom-0 left-4 right-4 h-px origin-left scale-x-0 bg-gradient-to-r from-[#70B7FF] to-transparent transition-transform duration-300 group-hover:scale-x-100"
                                aria-hidden="true"
                              />
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                </div>

                {slide.floatingLabels && slide.floatingLabels.length > 0 && (
                  <div className="absolute right-[3%] top-[60%] z-[8] w-[220px] sm:right-[4%] sm:w-[245px] md:right-[2.5%] md:top-[148px]">
                    <div className="flex flex-col gap-4 sm:gap-6">
                      {slide.floatingLabels.map((label) => {
                        const Icon = floatingIcons[label.icon];
                        return (
                          <div
                            key={`${label.icon}-${label.title}`}
                            className="hero-benefit-item flex w-full items-center gap-2.5 sm:gap-3.5"
                          >
                            <span className="hero-benefit-icon grid h-10 w-10 flex-none place-items-center rounded-full border border-white/70 bg-white/95 shadow-[0_9px_25px_rgba(7,30,68,0.2)] sm:h-11 sm:w-11">
                              <Icon className="hero-benefit-glyph h-[18px] w-[18px] text-navy sm:h-[19px] sm:w-[19px]" strokeWidth={1.9} />
                            </span>
                            <b className="hero-benefit-title block whitespace-nowrap font-display text-[17px] font-extrabold leading-none tracking-[-0.025em] sm:text-[18px]">
                              {label.title}
                            </b>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {slide.primaryButtonHref && (
                  <a
                    href={slide.primaryButtonHref}
                    aria-label="Explore HME services"
                    className="absolute bottom-5 right-5 z-20 hidden h-12 w-12 place-items-center rounded-full border border-white/15 bg-navy/55 text-white/80 backdrop-blur transition hover:bg-white/15 hover:text-white md:grid"
                  >
                    <ArrowDownToLine className="h-5 w-5" />
                  </a>
                )}
              </section>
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
                    className={`homepage-video-overlay homepage-video-overlay-${slide.overlay} pointer-events-none absolute inset-0 z-[1]`}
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
                    {slide.scrollDownLabel || ""}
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
