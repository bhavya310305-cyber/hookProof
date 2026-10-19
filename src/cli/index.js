#!/usr/bin/env node

import { Command } from "commander";

const program = new Command();

program
  .name("hookproof")
  .description("A webhook reliability testing tool")
  .version("0.1.0");

program
  .command("test")
  .description("Run webhook reliability tests")
  .action(() => {
    console.log("HookProof test command is working!");
  });

program.parse();