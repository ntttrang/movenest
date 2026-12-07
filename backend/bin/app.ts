#!/usr/bin/env node
import { App } from 'aws-cdk-lib'
import { defineApp } from '../lib/app.js'

const app = new App()
defineApp(app)
app.synth()
