import { CalendarCheck, CalendarClock, Clock, Filter, LayoutDashboard, MapPinned, Route, Settings2, Trophy, type LucideIcon } from 'lucide-react';

export const CATALOG: Array<{ id: string; title: string; icon: LucideIcon; about: string; graphs: number }> = [
  { id: 'overview', title: 'Executive overview', icon: LayoutDashboard, about: 'Visits, orders, distance and teams at a glance, against the previous period.', graphs: 7 },
  { id: 'funnel', title: 'Sales funnel and conversion', icon: Filter, about: 'From visit to order: conversion by person, city and category, and why visits fail.', graphs: 14 },
  { id: 'performance', title: 'Employee performance', icon: Trophy, about: 'Score ranking, one person against the team, consistency and growth.', graphs: 12 },
  { id: 'followups', title: 'Follow-ups and pipeline', icon: CalendarClock, about: 'Done on time, late or missed, and shops waiting for an order.', graphs: 6 },
  { id: 'coverage', title: 'Shops and coverage', icon: MapPinned, about: 'Which shops and areas are visited, neglected or never seen.', graphs: 12 },
  { id: 'time', title: 'Time and productivity', icon: Clock, about: 'Shop, travel and idle time, busy hours, late starts and long stops.', graphs: 11 },
  { id: 'travel', title: 'Travel and distance', icon: Route, about: 'Kilometres per day and person, km per visit, speed and monthly statement.', graphs: 5 },
  { id: 'attendance', title: 'Attendance', icon: CalendarCheck, about: 'Calendar, late marks, punch-in times, hours against shift and payroll summary.', graphs: 8 },
  { id: 'system', title: 'Admin and system', icon: Settings2, about: 'Logins, changes made, map usage, imports and app versions.', graphs: 7 },
];
