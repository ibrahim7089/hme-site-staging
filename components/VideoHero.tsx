import { getPublishedPageContent } from "@/lib/cms";
import { pageTemplate, type PageHeroSlide } from "@/lib/page-content";
import HomeHeroSlideshow from "./HomeHeroSlideshow";

export default async function VideoHero() {
  const managed = await getPublishedPageContent("home");
  const savedSlides = managed?.hero.heroSlides || [];
  const activeSlides = savedSlides.filter((slide: PageHeroSlide) => slide.active !== false);
  const slides = activeSlides.length > 0
    ? activeSlides
    : pageTemplate("home").hero.heroSlides || [];
  return <HomeHeroSlideshow slides={slides} />;
}
