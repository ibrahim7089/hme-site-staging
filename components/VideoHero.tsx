import HeroSlideshow from "@/components/HeroSlideshow";

const heroSlides = [
  {
    image: "/images/klia-branches-banner.webp",
    imageAlt: "HME KLIA branches at Petronas, Shell, and Mitsui",
  },
  {
    image: "/images/klia-branches-banner-2.webp",
    imageAlt: "HME currency exchange branches at KLIA",
  },
];

export default function VideoHero() {
  return (
    <section
      className="relative isolate h-[100svh] min-h-[560px] overflow-hidden bg-navy-deep"
      aria-label="HME branches near Kuala Lumpur International Airport"
    >
      <HeroSlideshow slides={heroSlides} />
    </section>
  );
}
