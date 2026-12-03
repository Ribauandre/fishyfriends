import React from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { PROFILE_PAGES, SECTIONS } from '../utils/navSections';

// Sub-tabs across the top of a section with more than one page (Compete: Fish Year, Tournaments
// and Crew; Plan: Trips and Waypoints; Water: Forecast and Gauges). Shown on those pages themselves, not
// on a single tournament, trip, river or fishing place, which have their own way back. Profile's
// two pages (You, Account) get the same.
export default function SectionTabs() {
  const { user, isMember, passwordRecovery } = useAuth();
  const { pathname } = useLocation();
  if (!user || !isMember || passwordRecovery) return null;
  const section = [...SECTIONS, { label: 'Profile', pages: PROFILE_PAGES }].find((candidate) => candidate.pages.length > 1 && candidate.pages.some((page) => page.to === pathname));
  if (!section) return null;
  return <nav className="section-tabs content-shell" aria-label={section.label}>
    {section.pages.map((page) => <NavLink key={page.to} to={page.to} end className={({ isActive }) => (isActive ? 'section-tab active' : 'section-tab')}>{page.label}</NavLink>)}
  </nav>;
}
