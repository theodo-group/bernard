create table employees (
  id serial primary key,
  name text not null,
  email text not null unique
);
